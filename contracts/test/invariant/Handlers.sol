// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {ChainConfig} from "../../src/chain/ChainConfig.sol";
import {WorkflowAgentV2} from "../../src/workflow/v2/WorkflowAgentV2.sol";
import {WorkflowProgramV2 as P} from "../../src/workflow/v2/WorkflowProgramV2.sol";
import {WorkflowVaultV2} from "../../src/workflow/v2/WorkflowVaultV2.sol";
import {MockERC20} from "../mocks/MockERC20.sol";

uint96 constant WEEKLY_LIMIT = 16e6;

contract WorkflowHandler is Test {
    uint256 private constant ACTOR_COUNT = 3;
    uint96 private constant MAX_TRANSFER = 12e6;
    string private constant TITLE = "Invariant workflow";
    bytes32 private constant TRANSFER = keccak256("Transfer(address,address,uint256)");

    enum Phase {
        Idle,
        Armed,
        Paused
    }

    struct Wallet {
        address owner;
        WorkflowVaultV2 vault;
        WorkflowAgentV2 agent;
        bytes32 workflow;
        uint64 epoch;
        Phase phase;
        bool scheduled;
        address recipient;
        uint96 cap;
        uint96 share;
        uint256 claim;
        uint256 weeklySpend;
    }

    MockERC20 private immutable usdc;
    MockERC20 private immutable weth;
    Wallet[ACTOR_COUNT] private wallets;
    uint256 private nextOrigin;

    bool public exceededCap;
    bool public skippedMovedFunds;
    bool public unauthorizedMutation;
    bool public wrongRecipient;

    constructor(
        MockERC20 usdc_,
        MockERC20 weth_,
        WorkflowVaultV2[ACTOR_COUNT] memory vaults,
        WorkflowAgentV2[ACTOR_COUNT] memory agents
    ) {
        usdc = usdc_;
        weth = weth_;
        for (uint256 index; index < ACTOR_COUNT; ++index) {
            Wallet storage wallet = wallets[index];
            wallet.owner = vaults[index].owner();
            wallet.vault = vaults[index];
            wallet.agent = agents[index];
            wallet.workflow = keccak256(abi.encode(wallet.owner));
        }
    }

    function position(uint256 index)
        external
        view
        returns (WorkflowVaultV2 vault, bytes32 workflow, uint256 claim, uint256 weeklySpend)
    {
        Wallet storage wallet = wallets[index];
        return (wallet.vault, wallet.workflow, wallet.claim, wallet.weeklySpend);
    }

    // V2 accepts ERC-20 deposits as transfers to the wallet's vault.
    function deposit(uint256 actor, uint256 amount) external {
        Wallet storage wallet = wallets[actor % ACTOR_COUNT];
        amount = bound(amount, 0, _min(usdc.balanceOf(wallet.owner), MAX_TRANSFER));
        vm.prank(wallet.owner);
        assertTrue(usdc.transfer(address(wallet.vault), amount));
        wallet.claim += amount;
    }

    function withdraw(uint256 actor, uint256 amount) external {
        Wallet storage wallet = wallets[actor % ACTOR_COUNT];
        amount = bound(amount, 0, _min(wallet.claim, MAX_TRANSFER));
        uint256 before = usdc.balanceOf(wallet.owner);
        vm.prank(wallet.owner);
        wallet.vault.withdraw(address(usdc), amount);
        assertEq(usdc.balanceOf(wallet.owner) - before, amount, "withdrawal did not pay owner");
        wallet.claim -= amount;
    }

    function createAndArm(
        uint256 actor,
        uint256 recipient,
        uint96 cap,
        uint96 share,
        bool scheduled
    ) external {
        uint256 index = actor % ACTOR_COUNT;
        Wallet storage wallet = wallets[index];
        if (wallet.phase == Phase.Idle) {
            _changeProgram(wallet, index, recipient, cap, share, scheduled);
        }
    }

    function changeProgram(
        uint256 actor,
        uint256 recipient,
        uint96 cap,
        uint96 share,
        bool scheduled
    ) external {
        uint256 index = actor % ACTOR_COUNT;
        Wallet storage wallet = wallets[index];
        if (wallet.phase == Phase.Armed) {
            _changeProgram(wallet, index, recipient, cap, share, scheduled);
        }
    }

    // The vault has no owner pause entrypoint. Revoke blocks pending settlements while the
    // agent entry stays armed. Unpause restores the signed program under a new epoch.
    function pause(uint256 actor) external {
        Wallet storage wallet = wallets[actor % ACTOR_COUNT];
        if (wallet.phase != Phase.Armed) return;
        vm.prank(wallet.owner);
        wallet.vault.revoke(wallet.workflow, wallet.epoch);
        wallet.phase = Phase.Paused;
    }

    function unpause(uint256 actor) external {
        Wallet storage wallet = wallets[actor % ACTOR_COUNT];
        if (wallet.phase == Phase.Paused) _arm(wallet);
    }

    function cancel(uint256 actor) external {
        Wallet storage wallet = wallets[actor % ACTOR_COUNT];
        if (wallet.phase == Phase.Idle) return;
        vm.startPrank(wallet.owner);
        if (wallet.phase == Phase.Armed) wallet.vault.revoke(wallet.workflow, wallet.epoch);
        wallet.agent.disable(wallet.workflow, wallet.epoch);
        vm.stopPrank();
        wallet.phase = Phase.Idle;
    }

    function run(uint256 actor, uint256 payment, bool replay) external {
        Wallet storage wallet = wallets[actor % ACTOR_COUNT];
        if (wallet.epoch == 0) return;
        P.Run memory callback;
        callback.epoch = wallet.epoch;
        callback.programHash =
            keccak256(_program(wallet.recipient, wallet.cap, wallet.share, wallet.scheduled));
        callback.originChain = wallet.scheduled ? uint32(ChainConfig.LASNA) : P.UNICHAIN_SEPOLIA;
        callback.originTransaction = bytes32(++nextOrigin);
        callback.originBlock = uint64(block.number + 1);
        callback.expiresAt = uint64(block.timestamp + 10 minutes);
        if (!wallet.scheduled) {
            callback.observed = bound(payment, 1, 2 * MAX_TRANSFER);
            callback.actor = wallet.recipient;
        }
        bytes32 runId = keccak256(
            abi.encode(
                address(wallet.agent),
                wallet.workflow,
                callback.originChain,
                callback.originTransaction,
                callback.originLogIndex
            )
        );
        _settle(wallet, callback, runId, false);
        if (replay) _settle(wallet, callback, runId, true);
    }

    function attemptNonOwnerMutation(uint256 actor, uint256 caller) external {
        uint256 index = actor % ACTOR_COUNT;
        Wallet storage wallet = wallets[index];
        address outsider = wallets[_otherActor(index, caller)].owner;
        bytes32 before = _authorization(wallet);
        bytes memory encoded = _program(outsider, MAX_TRANSFER, 1_000, !wallet.scheduled);

        vm.prank(outsider);
        (bool authorized,) = address(wallet.vault)
            .call(
                abi.encodeCall(
                    wallet.vault.authorize, (wallet.workflow, wallet.epoch + 1, encoded, TITLE)
                )
            );
        vm.prank(outsider);
        (bool enabled,) = address(wallet.agent)
            .call(
                abi.encodeCall(
                    wallet.agent.enable,
                    (wallet.workflow, wallet.epoch + 1, encoded, TITLE, uint64(block.number))
                )
            );
        if (wallet.phase == Phase.Armed) {
            vm.prank(outsider);
            (bool revoked,) = address(wallet.vault)
                .call(abi.encodeCall(wallet.vault.revoke, (wallet.workflow, wallet.epoch)));
            if (revoked) unauthorizedMutation = true;
        }
        if (wallet.phase != Phase.Idle) {
            vm.prank(outsider);
            (bool disabled,) = address(wallet.agent)
                .call(abi.encodeCall(wallet.agent.disable, (wallet.workflow, wallet.epoch)));
            if (disabled) unauthorizedMutation = true;
        }
        if (authorized || enabled || before != _authorization(wallet)) unauthorizedMutation = true;
    }

    function _settle(Wallet storage wallet, P.Run memory callback, bytes32 runId, bool replay)
        private
    {
        WorkflowVaultV2 vault = wallet.vault;
        uint256 vaultBefore = usdc.balanceOf(address(vault));
        uint256 ownerBefore = usdc.balanceOf(wallet.owner);
        uint256 recipientBefore = usdc.balanceOf(wallet.recipient);
        vm.recordLogs();
        vm.prank(vault.callbackProxy());
        vault.execute(address(wallet.agent), wallet.workflow, callback);
        (uint256 sent, bool misdirected) = _outflows(vm.getRecordedLogs(), wallet);

        uint8 outcome = vault.outcomes(runId);
        uint256 vaultAfter = usdc.balanceOf(address(vault));
        uint256 recipientAfter = usdc.balanceOf(wallet.recipient);
        if (
            outcome == vault.SKIPPED()
                && (sent != 0
                    || vaultBefore != vaultAfter
                    || recipientBefore != recipientAfter
                    || ownerBefore != usdc.balanceOf(wallet.owner))
        ) skippedMovedFunds = true;
        if (sent > wallet.cap || (!wallet.scheduled && sent > callback.observed)) {
            exceededCap = true;
        }

        uint256 planned;
        if (wallet.scheduled) {
            if (vaultBefore >= 2 * uint256(wallet.cap)) planned = wallet.cap;
        } else {
            planned = 2 * (callback.observed * wallet.share / P.BPS);
        }
        if (!replay) _checkOutcome(wallet, vaultBefore, planned, outcome);
        uint256 expected = outcome == vault.CONFIRMED() && !replay ? planned : 0;
        if (
            misdirected || sent != expected || vaultAfter + sent != vaultBefore
                || recipientAfter != recipientBefore + sent
        ) wrongRecipient = true;
        assertLe(expected, wallet.claim, "confirmed settlement exceeded tracked funds");
        wallet.claim -= expected;
        wallet.weeklySpend += sent;
        assertNotEq(outcome, 0, "callback did not record an outcome");
    }

    function _checkOutcome(Wallet storage wallet, uint256 available, uint256 planned, uint8 outcome)
        private
        view
    {
        if (wallet.phase != Phase.Armed || planned == 0) {
            assertEq(outcome, wallet.vault.SKIPPED(), "inactive or empty run should skip");
        } else if (planned <= wallet.cap) {
            bool funded = planned <= available && wallet.weeklySpend + planned <= WEEKLY_LIMIT;
            assertEq(
                outcome,
                funded ? wallet.vault.CONFIRMED() : wallet.vault.SKIPPED(),
                "settlement outcome disagrees with funding and budget"
            );
        }
    }

    function _outflows(Vm.Log[] memory logs, Wallet storage wallet)
        private
        view
        returns (uint256 sent, bool misdirected)
    {
        bytes32 source = bytes32(uint256(uint160(address(wallet.vault))));
        bytes32 destination = bytes32(uint256(uint160(wallet.recipient)));
        for (uint256 index; index < logs.length; ++index) {
            Vm.Log memory log = logs[index];
            if (
                (log.emitter == address(usdc) || log.emitter == address(weth))
                    && log.topics.length == 3 && log.topics[0] == TRANSFER
                    && log.topics[1] == source
            ) {
                if (log.topics[2] != destination || log.emitter != address(usdc)) {
                    misdirected = true;
                }
                if (log.emitter == address(usdc)) sent += abi.decode(log.data, (uint256));
            }
        }
    }

    function _changeProgram(
        Wallet storage wallet,
        uint256 index,
        uint256 recipient,
        uint96 cap,
        uint96 share,
        bool scheduled
    ) private {
        wallet.recipient = wallets[_otherActor(index, recipient)].owner;
        wallet.cap = uint96(bound(cap, 1e6, MAX_TRANSFER));
        wallet.share = uint96(bound(share, 1_000, P.BPS / 2));
        wallet.scheduled = scheduled;
        _arm(wallet);
    }

    function _arm(Wallet storage wallet) private {
        bytes memory encoded =
            _program(wallet.recipient, wallet.cap, wallet.share, wallet.scheduled);
        uint64 epoch = ++wallet.epoch;
        vm.startPrank(wallet.owner);
        if (epoch == 1) {
            wallet.vault
                .authorizeWithWeeklyBudget(wallet.workflow, epoch, encoded, TITLE, WEEKLY_LIMIT, 0);
        } else {
            wallet.vault.authorize(wallet.workflow, epoch, encoded, TITLE);
        }
        wallet.agent.enable(wallet.workflow, epoch, encoded, TITLE, uint64(block.number));
        vm.stopPrank();
        wallet.phase = Phase.Armed;
    }

    function _authorization(Wallet storage wallet) private view returns (bytes32) {
        (bytes32 hash, uint64 epoch, uint64 originAfter, bool active) =
            wallet.vault.authorizations(wallet.workflow);
        return keccak256(
            abi.encode(
                hash, epoch, originAfter, active, wallet.agent.watchingPaused(wallet.workflow)
            )
        );
    }

    function _program(address recipient, uint96 cap, uint96 share, bool scheduled)
        private
        pure
        returns (bytes memory)
    {
        P.Program memory program;
        program.version = 2;
        program.chain = P.UNICHAIN_SEPOLIA;
        program.originChain = P.UNICHAIN_SEPOLIA;
        program.usdcCap = cap;
        if (scheduled) {
            program.trigger = P.SCHEDULE;
            program.interval = 1 hours;
            program.nodes = new P.Node[](3);
            // Leave at least one payout's worth in the vault after a scheduled send.
            program.nodes[0].check = P.USDC_BELOW;
            program.nodes[0].value = 2 * uint128(cap);
            program.nodes[0].yes = 1;
            program.nodes[0].no = 2;
            program.nodes[2].actions = new P.Action[](1);
            program.nodes[2].actions[0] = P.Action(P.SEND, P.FIXED, cap, recipient);
        } else {
            program.trigger = P.PAYMENT;
            program.nodes = new P.Node[](1);
            program.nodes[0].actions = new P.Action[](2);
            program.nodes[0].actions[0] = P.Action(P.SEND, P.PERCENT, share, recipient);
            program.nodes[0].actions[1] = P.Action(P.SEND, P.PERCENT, share, recipient);
        }
        return abi.encode(program);
    }

    function _otherActor(uint256 index, uint256 seed) private pure returns (uint256) {
        return (index + 1 + seed % (ACTOR_COUNT - 1)) % ACTOR_COUNT;
    }

    function _min(uint256 a, uint256 b) private pure returns (uint256) {
        return a < b ? a : b;
    }
}
