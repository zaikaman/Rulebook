// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test} from "forge-std/Test.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ChainConfig} from "../../src/chain/ChainConfig.sol";
import {IV3SwapRouter} from "../../src/shared/UniswapV3.sol";
import {WorkflowProgramV2 as P} from "../../src/workflow/v2/WorkflowProgramV2.sol";
import {WorkflowProtocolsV2} from "../../src/workflow/v2/WorkflowProtocolsV2.sol";
import {WorkflowVaultStorageV2} from "../../src/workflow/v2/WorkflowVaultStorageV2.sol";
import {WorkflowVaultV2} from "../../src/workflow/v2/WorkflowVaultV2.sol";
import {MockERC20} from "../mocks/MockERC20.sol";
import {MockV3Router} from "../mocks/MockV3Router.sol";

uint24 constant POOL_FEE = 3_000;
uint256 constant POOL_PRICE = 2_000e18;

contract ReentrantV3Router {
    error NestedExecutionSucceeded();

    function exactInputSingle(IV3SwapRouter.ExactInputSingleParams calldata)
        external
        payable
        returns (uint256)
    {
        P.Run memory run;
        WorkflowVaultV2(payable(msg.sender)).execute(address(0), bytes32(0), run);
        revert NestedExecutionSucceeded();
    }
}

contract SettlementHandler is Test {
    error RouterRejected();

    enum RouterMode {
        Normal,
        Underfill,
        Revert,
        FalseReturn,
        MalformedReturn,
        Reenter
    }

    bytes32 private constant PAYMENT = keccak256("invariant settlement payment");
    bytes32 private constant BUY = keccak256("invariant buy");
    bytes32 private constant SELL = keccak256("invariant sell");
    string private constant TITLE = "Invariant settlement";
    uint16 private constant SLIPPAGE = 100;

    WorkflowVaultV2 private immutable vault;
    MockERC20 private immutable usdc;
    MockERC20 private immutable weth;
    MockV3Router private immutable router;
    address private immutable owner;
    address private immutable recipient;
    address private immutable agent;
    address private immutable callbackProxy;
    uint64 private nextEpoch;
    uint256 private nextOrigin;
    uint256 private paymentSpent;
    uint256 private usdcTradeSpent;
    uint256 private wethTradeSpent;
    uint256 private usdcClaim;
    uint256 private wethClaim;

    constructor(
        WorkflowVaultV2 vault_,
        MockERC20 usdc_,
        MockERC20 weth_,
        MockV3Router router_,
        address recipient_
    ) {
        vault = vault_;
        usdc = usdc_;
        weth = weth_;
        router = router_;
        owner = vault_.owner();
        recipient = recipient_;
        agent = vault_.agent();
        callbackProxy = vault_.callbackProxy();
        usdcClaim = usdc_.balanceOf(address(vault_));
        wethClaim = weth_.balanceOf(address(vault_));
    }

    function trade(bool sell, uint96 seed, uint8 routerMode) external {
        uint96 amount = sell ? uint96(bound(seed, 0.001 ether, 0.01 ether)) : _paymentAmount(seed);
        bytes32 workflow = sell ? SELL : BUY;
        P.Run memory run = _authorize(workflow, sell ? P.SELL : P.BUY, amount, 0);
        bytes32 runId = _id(workflow, run);
        uint256 swapsBefore = router.swapCount();
        RouterMode mode = RouterMode(routerMode % (uint8(type(RouterMode).max) + 1));
        if (mode != RouterMode.Normal && _checkRouterFault(mode, workflow, run, runId)) {
            return;
        }

        MockERC20 input = sell ? weth : usdc;
        MockERC20 output = sell ? usdc : weth;
        uint256 inputBefore = input.balanceOf(address(vault));
        uint256 outputBefore = output.balanceOf(address(vault));
        uint256 routerInputBefore = input.balanceOf(address(router));
        uint256 routerOutputBefore = output.balanceOf(address(router));
        uint256 recipientBefore = output.balanceOf(recipient);
        _execute(workflow, run, runId, vault.CONFIRMED());
        (address tokenIn, address tokenOut,, uint256 spent, uint256 floor, address to) =
            router.lastSwap();
        assertEq(tokenIn, address(input), "wrong swap input asset");
        assertEq(tokenOut, address(output), "wrong swap output asset");
        assertEq(to, address(vault), "swap output recipient must be the vault");
        assertEq(spent, amount, "swap exceeded or missed its signed amount");
        assertApproxEqRel(floor, _expectedFloor(sell, amount), 1e14, "unexpected swap floor");
        assertEq(input.balanceOf(address(vault)), inputBefore - amount, "vault swap input");
        assertEq(input.balanceOf(address(router)), routerInputBefore + amount, "router swap input");
        assertEq(output.balanceOf(address(vault)), outputBefore + floor, "vault swap output");
        assertEq(
            output.balanceOf(address(router)), routerOutputBefore - floor, "router swap output"
        );
        assertEq(output.balanceOf(recipient), recipientBefore, "swap paid payment recipient");
        assertEq(router.swapCount(), swapsBefore + 1, "unexpected number of swaps");

        if (sell) {
            wethClaim -= amount;
            usdcClaim += floor;
            wethTradeSpent += amount;
        } else {
            usdcClaim -= amount;
            wethClaim += floor;
            usdcTradeSpent += amount;
        }
        bytes32 settled = _funds();
        _execute(workflow, run, runId, vault.CONFIRMED());
        assertEq(_funds(), settled, "replayed swap moved funds");
        assertEq(router.swapCount(), swapsBefore + 1, "replayed swap reached router");
    }

    /// @return terminal Whether the vault recorded a failure and blocked redelivery.
    function _checkRouterFault(RouterMode mode, bytes32 workflow, P.Run memory run, bytes32 runId)
        private
        returns (bool terminal)
    {
        address target = address(router);
        bytes4 callSelector = IV3SwapRouter.exactInputSingle.selector;
        uint256 swapsBefore = router.swapCount();
        bytes32 before = _funds();
        bytes4 reason = WorkflowProtocolsV2.SlippageExceeded.selector;
        bytes memory routerCode;

        if (mode == RouterMode.Underfill) {
            router.setForcedOut(true, 1, true);
        } else if (mode == RouterMode.Revert) {
            reason = RouterRejected.selector;
            vm.mockCallRevert(target, callSelector, abi.encodeWithSelector(reason));
        } else if (mode == RouterMode.FalseReturn) {
            // The router ABI expects uint256. An ABI-encoded false decodes as zero output.
            vm.mockCall(target, callSelector, abi.encode(false));
        } else if (mode == RouterMode.MalformedReturn) {
            vm.mockCall(target, callSelector, hex"deadbeef");
        } else {
            reason = ReentrancyGuard.ReentrancyGuardReentrantCall.selector;
            routerCode = target.code;
            vm.etch(target, type(ReentrantV3Router).runtimeCode);
        }

        terminal = mode != RouterMode.MalformedReturn;
        uint8 failed = vault.FAILED();
        if (terminal) {
            vm.expectEmit(true, true, false, true, address(vault));
            emit WorkflowVaultStorageV2.Outcome(
                workflow, runId, run.epoch, failed, type(uint8).max, reason
            );
            _execute(workflow, run, runId, failed);
        } else {
            // Short return data makes the ABI decoder revert without an error payload.
            vm.prank(callbackProxy);
            vm.expectRevert(WorkflowVaultStorageV2.SettlementInterrupted.selector);
            vault.execute(agent, workflow, run);
            assertEq(vault.outcomes(runId), 0, "malformed return recorded an outcome");
        }

        if (mode == RouterMode.Underfill) router.setForcedOut(false, 0, false);
        else if (mode == RouterMode.Reenter) vm.etch(target, routerCode);
        else vm.clearMockedCalls();

        assertEq(_funds(), before, "router fault changed funds or allowances");
        assertEq(router.swapCount(), swapsBefore, "router fault changed swap count");
        if (terminal) {
            _execute(workflow, run, runId, failed);
            assertEq(_funds(), before, "terminal swap failure allowed redelivery to spend");
            assertEq(router.swapCount(), swapsBefore, "terminal swap failure reached the router");
        }
    }

    function interruptAndRetry(uint96 seed, bool budgetBlocked) external {
        uint96 amount = _paymentAmount(seed);
        P.Run memory run = _authorize(PAYMENT, P.SEND, amount, 0);
        bytes32 origin = _id(PAYMENT, run);
        if (budgetBlocked) _setBudget(run.epoch, uint96(paymentSpent) + amount - 1);

        bytes32 before = _funds();
        vm.prank(callbackProxy);
        vm.expectRevert(WorkflowVaultStorageV2.SettlementInterrupted.selector);
        vault.execute{gas: 105_000}(agent, PAYMENT, run);
        assertEq(vault.outcomes(origin), 0, "gas interruption recorded an outcome");
        assertEq(_funds(), before, "gas interruption moved funds");

        if (budgetBlocked) {
            uint8 skipped = vault.SKIPPED();
            (,,,,,, uint64 resetsAt, uint32 revision) = vault.weeklyBudget(PAYMENT);
            vm.expectEmit(true, true, true, true, address(vault));
            emit WorkflowVaultStorageV2.BudgetRetry(
                PAYMENT,
                run.epoch,
                origin,
                resetsAt - 7 days,
                revision,
                run.expiresAt,
                run.originTransaction,
                run.originLogIndex,
                run.originBlock,
                run.observed,
                run.actor
            );
            _execute(PAYMENT, run, origin, skipped);
            assertEq(_funds(), before, "budget rejection moved funds");

            uint64 deadline = run.expiresAt;
            run.expiresAt = deadline + 1;
            run.observationId = P.retryEvidence(deadline);
            origin = P.retryRunId(origin, deadline);
            _setBudget(run.epoch, uint96(paymentSpent) + amount);
        }
        uint256 recipientBefore = usdc.balanceOf(recipient);
        _execute(PAYMENT, run, origin, vault.CONFIRMED());
        assertEq(usdc.balanceOf(recipient), recipientBefore + amount, "retry missed its recipient");
        usdcClaim -= amount;
        paymentSpent += amount;
        bytes32 settled = _funds();
        _execute(PAYMENT, run, origin, vault.CONFIRMED());
        assertEq(_funds(), settled, "replayed retry moved funds");
    }

    function expire(uint96 seed, bool programExpires) external {
        uint96 amount = _paymentAmount(seed);
        uint64 deadline = uint64(vm.getBlockTimestamp() + 1);
        P.Run memory run = _authorize(PAYMENT, P.SEND, amount, programExpires ? deadline : 0);
        if (!programExpires) run.expiresAt = deadline;
        bytes32 origin = _id(PAYMENT, run);
        bytes32 before = _funds();
        vm.warp(uint256(deadline) + 1);
        _execute(PAYMENT, run, origin, vault.EXPIRED());
        (,,, bool active) = vault.authorizations(PAYMENT);
        assertEq(active, !programExpires, "wrong authorization state after expiry");
        assertEq(_funds(), before, "expired run moved funds");
        _execute(PAYMENT, run, origin, vault.EXPIRED());
        assertEq(_funds(), before, "replayed expired run moved funds");
    }

    function assertAssetsBacked() external view {
        assertEq(usdc.balanceOf(address(vault)), usdcClaim, "settlement USDC accounting");
        assertEq(weth.balanceOf(address(vault)), wethClaim, "settlement WETH accounting");
        assertEq(usdc.allowance(address(vault), address(router)), 0, "residual USDC allowance");
        assertEq(weth.allowance(address(vault), address(router)), 0, "residual WETH allowance");
    }

    function assertSpend() external view {
        (,, uint128 usdcCharged, uint128 wethCharged,,,,) = vault.weeklyBudget(BUY);
        assertEq(usdcCharged, usdcTradeSpent, "buy charged wrong USDC amount");
        assertEq(wethCharged, 0, "buy charged WETH");
        (,, usdcCharged, wethCharged,,,,) = vault.weeklyBudget(SELL);
        assertEq(usdcCharged, 0, "sell charged USDC");
        assertEq(wethCharged, wethTradeSpent, "sell charged wrong WETH amount");
        (,, usdcCharged, wethCharged,,,,) = vault.weeklyBudget(PAYMENT);
        assertEq(usdcCharged, paymentSpent, "retry or expiry changed payment spend");
        assertEq(wethCharged, 0, "payment charged WETH");
    }

    function assertCanExit() external {
        _assertWithdrawal(usdc, usdcClaim);
        _assertWithdrawal(weth, wethClaim);
    }

    function _assertWithdrawal(MockERC20 token, uint256 claim) private {
        uint256 before = token.balanceOf(owner);
        vm.prank(owner);
        vault.withdraw(address(token), claim);
        assertEq(token.balanceOf(owner), before + claim, "settlement owner could not exit");
    }

    function _authorize(bytes32 workflow, uint8 action, uint96 amount, uint64 expires)
        private
        returns (P.Run memory run)
    {
        bool payment = action == P.SEND;
        bool sell = action == P.SELL;
        P.Program memory program;
        program.version = 2;
        program.chain = P.UNICHAIN_SEPOLIA;
        program.originChain = P.UNICHAIN_SEPOLIA;
        program.trigger = payment ? P.PAYMENT : P.SCHEDULE;
        program.interval = payment ? 0 : 1 hours;
        program.usdcCap = sell ? 0 : amount;
        program.wethCap = sell ? amount : 0;
        program.slippage = payment ? 0 : SLIPPAGE;
        program.expires = expires;
        program.nodes = new P.Node[](1);
        program.nodes[0].actions = new P.Action[](1);
        program.nodes[0].actions[0] =
            P.Action(action, P.FIXED, amount, payment ? recipient : address(0));
        bytes memory encoded = abi.encode(program);
        run.epoch = ++nextEpoch;
        vm.prank(owner);
        if (payment) vault.authorizeWithWeeklyBudget(workflow, run.epoch, encoded, TITLE, 0, 0);
        else vault.authorize(workflow, run.epoch, encoded, TITLE);

        run.programHash = keccak256(encoded);
        run.originChain = payment ? P.UNICHAIN_SEPOLIA : uint32(ChainConfig.LASNA);
        run.originTransaction = bytes32(++nextOrigin);
        run.originBlock = uint64(block.number + 1);
        run.expiresAt = uint64(vm.getBlockTimestamp() + 10 minutes);
        if (payment) {
            run.actor = recipient;
            run.observed = amount;
        }
    }

    function _setBudget(uint64 epoch, uint96 limit) private {
        (,,,,,,, uint32 revision) = vault.weeklyBudget(PAYMENT);
        vm.prank(owner);
        vault.setWeeklyBudget(PAYMENT, epoch, revision, limit, 0);
    }

    function _execute(bytes32 workflow, P.Run memory run, bytes32 id, uint8 expected) private {
        vm.prank(callbackProxy);
        vault.execute(agent, workflow, run);
        assertEq(vault.outcomes(id), expected, "unexpected settlement outcome");
    }

    function _id(bytes32 workflow, P.Run memory run) private view returns (bytes32) {
        return keccak256(
            abi.encode(agent, workflow, run.originChain, run.originTransaction, run.originLogIndex)
        );
    }

    function _funds() private view returns (bytes32) {
        return keccak256(
            abi.encode(
                usdc.balanceOf(address(vault)),
                weth.balanceOf(address(vault)),
                usdc.balanceOf(address(router)),
                weth.balanceOf(address(router)),
                usdc.balanceOf(recipient),
                weth.balanceOf(recipient),
                usdc.allowance(address(vault), address(router)),
                weth.allowance(address(vault), address(router))
            )
        );
    }

    function _paymentAmount(uint96 seed) private pure returns (uint96) {
        return uint96(bound(seed, 1e6, 2e6));
    }

    function _expectedFloor(bool sell, uint256 amount) private pure returns (uint256) {
        // USDC has 6 decimals, WETH has 18, and POOL_PRICE is scaled by 1e18.
        uint256 gross = sell ? amount * POOL_PRICE / 1e30 : amount * 1e30 / POOL_PRICE;
        uint256 net = gross * (1e6 - POOL_FEE) / 1e6;
        // The relative comparison allows for rounding the fixture's Q96 price and token amounts.
        return net * (P.BPS - SLIPPAGE) / P.BPS;
    }
}
