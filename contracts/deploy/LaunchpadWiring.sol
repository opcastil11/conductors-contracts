// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "../AgentLaunchpad.sol";
import "../KycRegistry.sol";

/**
 * One-shot wiring for a launchpad deployed from a wallet that must not end up owning it.
 *
 * The launchpad is deployed with this contract's predicted address as owner; this constructor
 * then deploys the KycRegistry, does the owner-only first-time wiring (registry and controller
 * factory apply at once only before the first launch), hands the launcher role to `operator`
 * and transfers ownership to it. The deploying wallet never holds a role, and no setup tx is
 * left for the operator's hot key, which stays on the server.
 */
contract LaunchpadWiring {
    event Wired(address launchpad, address kycRegistry, address controllerFactory, address operator);

    constructor(AgentLaunchpad lp, address controllerFactory, address operator) {
        require(lp.owner() == address(this), "not owner");
        KycRegistry kyc = new KycRegistry(operator, operator);
        lp.setKycRegistry(address(kyc));
        lp.setControllerFactory(controllerFactory);
        lp.setAuthorizedLauncher(operator, true);
        lp.setAuthorizedLauncher(address(this), false);
        lp.transferOwnership(operator);
        emit Wired(address(lp), address(kyc), controllerFactory, operator);
    }
}
