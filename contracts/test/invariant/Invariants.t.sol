// SPDX-License-Identifier: MIT
pragma solidity 0.8.29;

import {Test} from "forge-std/Test.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ChainConfig} from "../../src/chain/ChainConfig.sol";
import {WorkflowAgentFactoryV2} from "../../src/workflow/v2/WorkflowAgentFactoryV2.sol";
import {WorkflowAgentReactV2} from "../../src/workflow/v2/WorkflowAgentReactV2.sol";
import {WorkflowAgentV2} from "../../src/workflow/v2/WorkflowAgentV2.sol";
import {WorkflowProgramV2 as P} from "../../src/workflow/v2/WorkflowProgramV2.sol";
import {WorkflowProgramValidatorV2} from "../../src/workflow/v2/WorkflowProgramValidatorV2.sol";
import {WorkflowProtocolsV2} from "../../src/workflow/v2/WorkflowProtocolsV2.sol";
import {WorkflowVaultFactoryV2} from "../../src/workflow/v2/WorkflowVaultFactoryV2.sol";
import {WorkflowVaultV2} from "../../src/workflow/v2/WorkflowVaultV2.sol";
import {MockERC20} from "../mocks/MockERC20.sol";
import {MockSystemContract} from "../mocks/MockSystemContract.sol";
import {MockV3Pool} from "../mocks/MockV3Pool.sol";
import {MockV3Router} from "../mocks/MockV3Router.sol";
import {WorkflowHandler, WEEKLY_LIMIT} from "./Handlers.sol";
import {SettlementHandler, POOL_FEE, POOL_PRICE} from "./SettlementHandler.sol";

/// forge-config: default.invariant.fail-on-revert = true
/// forge-config: ci.invariant.fail-on-revert = true
contract WorkflowV2Invariants is Test {
    uint256 private constant ACTOR_COUNT = 3;

    MockERC20 private usdc;
    WorkflowHandler private handler;
    SettlementHandler private settlementHandler;

    function setUp() public {
        vm.warp(12 hours);
        vm.roll(100);

        usdc = new MockERC20("USDC", "USDC", 6);
        MockERC20 weth = new MockERC20("WETH", "WETH", 18);
        MockV3Pool pool = new MockV3Pool(address(usdc), address(weth), POOL_FEE);
        MockV3Router router = new MockV3Router();
        router.setPool(address(usdc), address(weth), POOL_FEE, address(pool));
        uint256 priceRoot = Math.sqrt(Math.mulDiv(1e30, 1e18, POOL_PRICE));
        pool.setPrice(uint160(((uint256(1) << 96) * priceRoot) / 1e9), 1 ether);
        usdc.mint(address(router), 100_000e6);
        weth.mint(address(router), 100 ether);

        vm.chainId(ChainConfig.LASNA);
        MockSystemContract system = new MockSystemContract();
        WorkflowProgramValidatorV2 agentValidator = new WorkflowProgramValidatorV2();
        WorkflowAgentReactV2 reactModule = new WorkflowAgentReactV2(system, agentValidator);
        WorkflowAgentV2 agentImpl =
            new WorkflowAgentV2(system, agentValidator, address(reactModule));
        WorkflowAgentFactoryV2 agentFactory =
            new WorkflowAgentFactoryV2(system, agentValidator, address(agentImpl));

        vm.chainId(P.UNICHAIN_SEPOLIA);
        address proxy = ChainConfig.unichainSepolia().callbackProxy;
        vm.etch(proxy, hex"00");
        WorkflowProtocolsV2.Networks memory market;
        market.usdc = address(usdc);
        market.weth = address(weth);
        market.pair = address(pool);
        market.router = address(router);
        market.poolFee = POOL_FEE;
        WorkflowProgramValidatorV2 vaultValidator = new WorkflowProgramValidatorV2();
        WorkflowVaultV2 vaultImpl = new WorkflowVaultV2(
            proxy, address(0), address(0), P.UNICHAIN_SEPOLIA, market, vaultValidator
        );
        WorkflowVaultFactoryV2 vaultFactory =
            new WorkflowVaultFactoryV2(vaultValidator, address(vaultImpl));

        WorkflowAgentV2[ACTOR_COUNT] memory agents;
        WorkflowVaultV2[ACTOR_COUNT] memory vaults;
        for (uint256 index; index < ACTOR_COUNT; ++index) {
            address owner = vm.addr(index + 1);
            usdc.mint(owner, 32e6);
            (vaults[index], agents[index]) = _deployWallet(owner, agentFactory, vaultFactory);
        }

        handler = new WorkflowHandler(usdc, weth, vaults, agents);
        handler.deposit(0, 4e6);
        handler.createAndArm(0, 0, 6e6, 2_500, false);
        handler.deposit(1, 4e6);
        handler.createAndArm(1, 0, 2e6, 0, true);
        // Exercise the scheduled send at the threshold and the empty branch below it.
        handler.run(1, 0, true);
        handler.run(1, 0, false);
        targetContract(address(handler));

        (WorkflowVaultV2 settlementVault,) =
            _deployWallet(vm.addr(ACTOR_COUNT + 1), agentFactory, vaultFactory);
        // Bound worst-case spending across 64 calls without replenishing this vault mid-campaign.
        usdc.mint(address(settlementVault), 200e6);
        weth.mint(address(settlementVault), 1 ether);
        settlementHandler =
            new SettlementHandler(settlementVault, usdc, weth, router, vaults[0].owner());
        bytes4[] memory settlementActions = new bytes4[](3);
        settlementActions[0] = settlementHandler.trade.selector;
        settlementActions[1] = settlementHandler.interruptAndRetry.selector;
        settlementActions[2] = settlementHandler.expire.selector;
        targetContract(address(settlementHandler));
        targetSelector(FuzzSelector(address(settlementHandler), settlementActions));
    }

    function _deployWallet(
        address owner,
        WorkflowAgentFactoryV2 agentFactory,
        WorkflowVaultFactoryV2 vaultFactory
    ) private returns (WorkflowVaultV2 vault, WorkflowAgentV2 agent) {
        vm.chainId(ChainConfig.LASNA);
        vm.prank(owner);
        agent = WorkflowAgentV2(payable(agentFactory.create()));
        vm.chainId(P.UNICHAIN_SEPOLIA);
        vm.prank(owner);
        vault = WorkflowVaultV2(payable(vaultFactory.create(address(agent))));
        vm.chainId(ChainConfig.LASNA);
        vm.prank(owner);
        agent.linkVault(P.UNICHAIN_SEPOLIA, address(vault));
    }

    function invariant_assetsBacked() public view {
        settlementHandler.assertAssetsBacked();
        // Each vault backs exactly one owner. Checking each vault also implies aggregate backing.
        for (uint256 index; index < ACTOR_COUNT; ++index) {
            (WorkflowVaultV2 vault,, uint256 claim,) = handler.position(index);
            assertGe(usdc.balanceOf(address(vault)), claim, "owner's claim is undercollateralized");
        }
    }

    function invariant_workflowCapRespected() public view {
        settlementHandler.assertSpend();
        assertFalse(handler.exceededCap(), "settlement exceeded its signed cap or payment");
        for (uint256 index; index < ACTOR_COUNT; ++index) {
            (WorkflowVaultV2 vault, bytes32 workflow,, uint256 spend) = handler.position(index);
            (uint96 limit,, uint128 charged,,,,, uint32 revision) = vault.weeklyBudget(workflow);
            if (revision == 0) continue;
            assertEq(limit, WEEKLY_LIMIT, "configured weekly limit changed");
            assertEq(charged, spend, "weekly accounting diverged from actual transfers");
            assertLe(spend, limit, "workflow exceeded its weekly budget");
        }
    }

    function invariant_skippedIsNetZero() public view {
        assertFalse(handler.skippedMovedFunds(), "SKIPPED settlement moved funds");
    }

    function invariant_userCanAlwaysExit() public {
        // V2 token balances are entirely unreserved. Probe the actual owner withdrawal and
        // restore state so the probe cannot affect the handler's next action.
        uint256 snapshot = vm.snapshotState();
        settlementHandler.assertCanExit();
        for (uint256 index; index < ACTOR_COUNT; ++index) {
            (WorkflowVaultV2 vault,, uint256 claim,) = handler.position(index);
            if (claim == 0) continue;
            address owner = vault.owner();
            uint256 before = usdc.balanceOf(owner);
            vm.prank(owner);
            vault.withdraw(address(usdc), claim);
            assertEq(usdc.balanceOf(owner), before + claim, "owner could not withdraw full claim");
        }
        assertTrue(vm.revertToStateAndDelete(snapshot));
    }

    function invariant_onlyOwnerMutates() public view {
        assertFalse(handler.unauthorizedMutation(), "outsider changed workflow configuration");
    }

    function invariant_fundsOnlyToRecipient() public view {
        assertFalse(handler.wrongRecipient(), "unexpected settlement outflow");
    }
}
