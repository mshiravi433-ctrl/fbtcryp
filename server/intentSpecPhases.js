/**
 * FBT INTENT AI — specification phase registry (leaf module).
 *
 * The authoritative list of specification phases (10–218) with their
 * implementation sources and probe files. Kept dependency-free (node builtins
 * only) so both the status reporter and the runtime plane-input collector can
 * import it without a module cycle.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/* Vercel functions do not promise the repository root as process.cwd().
   Resolve source/test probes from this module's location so a valid deploy is
   not reported as partial merely because the function was invoked elsewhere. */
export const REPOSITORY_ROOT = fileURLToPath(new URL('../', import.meta.url));
export const sourceExists = (file) => existsSync(resolve(REPOSITORY_ROOT, file));
const BASE_SPEC_PHASES = Object.freeze([
  { phase: 10, id: 'agent-marketplace-trust', title: 'External Agent Marketplace و Trust', implementation: 'implemented', source: ['server/ecosystemRegistry.js', 'server/ecosystemCertifications.js', 'src/lib/intent-ai/externalAgentTrust.js'], tests: ['test/intent-ai/phase10-agent-trust-probe.mjs'], requiredEvidence: ['approved-durable-registry', 'certificate-authority', 'sandbox-operator', 'external-transport', 'smart-wallet-session-provider'] },
  { phase: 11, id: 'strategy-competition-and-simulation', title: 'Strategy Generation و Competition و Simulation', implementation: 'implemented', source: ['src/lib/intent-ai/strategyCompetition.js', 'server/fios/routeSimulator.js', 'server/fios/smartMoneyIntel.js', 'server/fios/competition.js'], tests: ['test/intent-ai/phase11-strategy-competition-probe.mjs', 'test/intent-ai/phase11-live-strategy-probe.mjs'], requiredEvidence: ['route-simulation-provider', 'observed-evidence'] },
  { phase: 12, id: 'smart-wallet-policy-guardian', title: 'Smart Wallet و Guardian Policy', implementation: 'implemented', source: ['src/lib/intent-ai/smartWalletPolicy.js'], tests: ['test/intent-ai/phase12-smart-wallet-policy-probe.mjs'], requiredEvidence: ['smart-wallet-provider', 'independent-guardian', 'signer-runtime'] },
  { phase: 13, id: 'live-recurring-intents', title: 'Live و Recurring Intents', implementation: 'implemented', source: ['src/lib/intent-ai/liveRecurringIntents.js'], tests: ['test/intent-ai/phase13-live-recurring-probe.mjs'], requiredEvidence: ['live-monitor', 'receipt-provider', 'scheduler-operator'] },
  { phase: 14, id: 'intent-genome-and-memory', title: 'Intent Genome و Local-First Memory', implementation: 'implemented', source: ['src/lib/intent-ai/intentGenomeMemory.js'], tests: ['test/intent-ai/phase14-genome-memory-probe.mjs'], requiredEvidence: ['encrypted-device-store', 'learning-consent-store', 'retention-operator'] },
  { phase: 15, id: 'external-agent-runtime', title: 'External Agent Runtime', implementation: 'implemented', source: ['src/lib/intent-ai/externalAgentRuntime.js'], tests: ['test/intent-ai/phase15-external-runtime-probe.mjs'], requiredEvidence: ['runtime-adapter', 'session-key-provider', 'sandbox-runtime', 'operator'] },
  { phase: 16, id: 'execution-adapter-activation', title: 'Execution Adapter Activation', implementation: 'implemented', source: ['src/lib/intent-ai/executionAdapters.js'], tests: ['test/intent-ai/phase16-adapter-activation-probe.mjs'], requiredEvidence: ['wallet-provider', 'broker-provider', 'bridge-provider', 'signer', 'venue-health'] },
  { phase: 17, id: 'onchain-policy-enforcement', title: 'On-Chain Policy Enforcement', implementation: 'implemented', source: ['src/lib/intent-ai/onchainPolicy.js'], tests: ['test/intent-ai/phase17-onchain-policy-probe.mjs'], requiredEvidence: ['deployed-smart-account', 'policy-contract', 'rpc-proof', 'onchain-revoke'] },
  { phase: 18, id: 'observability-and-proof', title: 'Observability و Proof', implementation: 'implemented', source: ['src/lib/intent-ai/observabilityProof.js'], tests: ['test/intent-ai/phase18-observability-proof-probe.mjs'], requiredEvidence: ['durable-immutable-audit', 'receipt-verifier', 'backup-drill', 'incident-operator'] },
  { phase: 19, id: 'security-privacy-compliance', title: 'Security و Privacy و Compliance', implementation: 'implemented', source: ['src/lib/intent-ai/securityCompliance.js'], tests: ['test/intent-ai/phase19-security-compliance-probe.mjs'], requiredEvidence: ['threat-review', 'independent-security-review', 'privacy-review', 'compliance-review'] },
  { phase: 20, id: 'launch-governance', title: 'Launch و Governance', implementation: 'implemented', source: ['src/lib/intent-ai/launchGovernance.js'], tests: ['test/intent-ai/phase20-launch-governance-probe.mjs'], requiredEvidence: ['reproducible-deployment', 'rollback-drill', 'slo-measurement', 'public-runtime-status', 'incident-drill'] },
  { phase: 21, id: 'operational-activation', title: 'Operational Activation و Launch Readiness', implementation: 'implemented', source: ['src/lib/intent-ai/operationalActivation.js', 'server/intentOperationalEvidence.js'], tests: ['test/intent-ai/phase21-operational-activation-probe.mjs'], requiredEvidence: ['approved-durable-registry', 'certificate-authority', 'sandbox-operator', 'simulator', 'monitor', 'smart-wallet', 'production-signer', 'wallet-provider', 'venue-health', 'rpc', 'policy-contract', 'durable-immutable-audit', 'backup-restore-drill', 'independent-security-review', 'reproducible-deployment', 'rollback-drill', 'slo-measurement'] },
  { phase: 22, id: 'registry-ca-ops', title: 'Durable Registry و CA Operations', implementation: 'implemented', source: ['src/lib/intent-ai/phase22RegistryCaOps.js'], tests: ['test/intent-ai/phase22-registry-ca-ops-probe.mjs'], requiredEvidence: ['approved-durable-registry', 'certificate-authority', 'restart-recovery'] },
  { phase: 23, id: 'sandbox-mesh', title: 'Sandbox Operator Mesh', implementation: 'implemented', source: ['src/lib/intent-ai/phase23SandboxMesh.js'], tests: ['test/intent-ai/phase23-sandbox-mesh-probe.mjs'], requiredEvidence: ['sandbox-operator', 'isolation-attestation'] },
  { phase: 24, id: 'sim-monitor-ops', title: 'Simulator Monitor Scheduler Ops', implementation: 'implemented', source: ['src/lib/intent-ai/phase24SimMonitorOps.js'], tests: ['test/intent-ai/phase24-sim-monitor-ops-probe.mjs'], requiredEvidence: ['simulator', 'monitor', 'scheduler-operator'] },
  { phase: 25, id: 'signer-guardian-ops', title: 'Smart Wallet Guardian Signer Ops', implementation: 'implemented', source: ['src/lib/intent-ai/phase25SignerGuardianOps.js'], tests: ['test/intent-ai/phase25-signer-guardian-ops-probe.mjs'], requiredEvidence: ['smart-wallet', 'independent-guardian', 'production-signer'] },
  { phase: 26, id: 'venue-federation', title: 'Venue و Adapter Federation', implementation: 'implemented', source: ['src/lib/intent-ai/phase26VenueFederation.js'], tests: ['test/intent-ai/phase26-venue-federation-probe.mjs'], requiredEvidence: ['wallet-provider', 'broker-provider', 'bridge-provider', 'venue-health'] },
  { phase: 27, id: 'rpc-policy-ops', title: 'RPC Quorum و On-Chain Policy Ops', implementation: 'implemented', source: ['src/lib/intent-ai/phase27RpcPolicyOps.js'], tests: ['test/intent-ai/phase27-rpc-policy-ops-probe.mjs'], requiredEvidence: ['rpc', 'policy-contract', 'code-hash-proof'] },
  { phase: 28, id: 'audit-dr-ops', title: 'Immutable Audit و Disaster Recovery Ops', implementation: 'implemented', source: ['src/lib/intent-ai/phase28AuditDrOps.js'], tests: ['test/intent-ai/phase28-audit-dr-ops-probe.mjs'], requiredEvidence: ['durable-immutable-audit', 'backup-restore-drill'] },
  { phase: 29, id: 'assurance-network', title: 'Independent Assurance Network', implementation: 'implemented', source: ['src/lib/intent-ai/phase29AssuranceNetwork.js'], tests: ['test/intent-ai/phase29-assurance-network-probe.mjs'], requiredEvidence: ['independent-security-review', 'privacy-review', 'compliance-review'] },
  { phase: 30, id: 'launch-control-plane', title: 'Launch Control Plane', implementation: 'implemented', source: ['src/lib/intent-ai/phase30LaunchControlPlane.js', 'src/lib/intent-ai/controlPlaneActivation.js'], tests: ['test/intent-ai/phase30-launch-control-plane-probe.mjs'], requiredEvidence: ['reproducible-deployment', 'rollback-drill', 'slo-measurement', 'launch-freeze-control'] },
  { phase: 31, id: 'incident-command', title: 'Incident Command', implementation: 'implemented', source: ['src/lib/intent-ai/phase31IncidentCommand.js'], tests: ['test/intent-ai/phase31-incident-command-probe.mjs'], requiredEvidence: ['incident-commander', 'incident-declaration'] },
  { phase: 32, id: 'secret-rotation', title: 'Secret Manager و Key Rotation', implementation: 'implemented', source: ['src/lib/intent-ai/phase32SecretRotation.js'], tests: ['test/intent-ai/phase32-secret-rotation-probe.mjs'], requiredEvidence: ['attested-secret-manager', 'dual-control-rotation'] },
  { phase: 33, id: 'failover-capacity', title: 'Failover و Capacity', implementation: 'implemented', source: ['src/lib/intent-ai/phase33FailoverCapacity.js'], tests: ['test/intent-ai/phase33-failover-capacity-probe.mjs'], requiredEvidence: ['primary-region', 'secondary-region', 'failover-drill'] },
  { phase: 34, id: 'abuse-rate-limits', title: 'Abuse و Rate Limit Ops', implementation: 'implemented', source: ['src/lib/intent-ai/phase34AbuseRateLimits.js'], tests: ['test/intent-ai/phase34-abuse-rate-limits-probe.mjs'], requiredEvidence: ['enforced-rate-limiter'] },
  { phase: 35, id: 'public-disclosure', title: 'Public Disclosure', implementation: 'implemented', source: ['src/lib/intent-ai/phase35PublicDisclosure.js'], tests: ['test/intent-ai/phase35-public-disclosure-probe.mjs'], requiredEvidence: ['attested-disclosure-channel'] },
  { phase: 36, id: 'residency-legal-hold', title: 'Residency و Legal Hold', implementation: 'implemented', source: ['src/lib/intent-ai/phase36ResidencyLegalHold.js'], tests: ['test/intent-ai/phase36-residency-hold-probe.mjs'], requiredEvidence: ['residency-enforcement', 'legal-hold-control'] },
  { phase: 37, id: 'dependency-attestation', title: 'Dependency Attestation', implementation: 'implemented', source: ['src/lib/intent-ai/phase37DependencyAttestation.js'], tests: ['test/intent-ai/phase37-dependency-attestation-probe.mjs'], requiredEvidence: ['sbom-attestation', 'supplier-attestation'] },
  { phase: 38, id: 'continuous-verification', title: 'Continuous Verification', implementation: 'implemented', source: ['src/lib/intent-ai/phase38ContinuousVerification.js'], tests: ['test/intent-ai/phase38-continuous-verification-probe.mjs'], requiredEvidence: ['continuous-probe'] },
  { phase: 39, id: 'gameday-rehearsal', title: 'Game Day Rehearsal', implementation: 'implemented', source: ['src/lib/intent-ai/phase39GameDayRehearsal.js'], tests: ['test/intent-ai/phase39-gameday-rehearsal-probe.mjs'], requiredEvidence: ['executed-rehearsal'] },
  { phase: 40, id: 'sustainment-governance', title: 'Sustainment Governance', implementation: 'implemented', source: ['src/lib/intent-ai/phase40SustainmentGovernance.js'], tests: ['test/intent-ai/phase40-sustainment-governance-probe.mjs'], requiredEvidence: ['accountable-owner', 'review-cadence'] },
  { phase: 41, id: 'release-train', title: 'Release Train و Change Freeze', implementation: 'implemented', source: ['src/lib/intent-ai/phase41ReleaseTrain.js'], tests: ['test/intent-ai/phase41-release-train-probe.mjs'], requiredEvidence: ['attested-release-train', 'reviewed-change'] },
  { phase: 42, id: 'break-glass-support', title: 'Support و Break-Glass', implementation: 'implemented', source: ['src/lib/intent-ai/phase42BreakGlassSupport.js'], tests: ['test/intent-ai/phase42-break-glass-probe.mjs'], requiredEvidence: ['support-actor', 'guardian-for-break-glass'] },
  { phase: 43, id: 'cost-kill-spend', title: 'Cost و Kill-Spend', implementation: 'implemented', source: ['src/lib/intent-ai/phase43CostKillSpend.js'], tests: ['test/intent-ai/phase43-cost-kill-spend-probe.mjs'], requiredEvidence: ['spend-cap', 'kill-spend-control'] },
  { phase: 44, id: 'workforce-access', title: 'Workforce Access', implementation: 'implemented', source: ['src/lib/intent-ai/phase44WorkforceAccess.js'], tests: ['test/intent-ai/phase44-workforce-access-probe.mjs'], requiredEvidence: ['sso-mfa', 'least-privilege'] },
  { phase: 45, id: 'telemetry-integrity', title: 'Telemetry Integrity', implementation: 'implemented', source: ['src/lib/intent-ai/phase45TelemetryIntegrity.js'], tests: ['test/intent-ai/phase45-telemetry-integrity-probe.mjs'], requiredEvidence: ['attested-telemetry', 'opt-in'] },
  { phase: 46, id: 'model-supply-chain', title: 'Model Supply Chain', implementation: 'implemented', source: ['src/lib/intent-ai/phase46ModelSupplyChain.js'], tests: ['test/intent-ai/phase46-model-supply-probe.mjs'], requiredEvidence: ['model-attestation', 'pinned-prompt'] },
  { phase: 47, id: 'agent-fleet-gov', title: 'External Agent Fleet', implementation: 'implemented', source: ['src/lib/intent-ai/phase47AgentFleetGov.js'], tests: ['test/intent-ai/phase47-agent-fleet-probe.mjs'], requiredEvidence: ['fleet-attestation', 'fleet-sandbox'] },
  { phase: 48, id: 'capital-bond-ops', title: 'Capital و Bond Ops', implementation: 'implemented', source: ['src/lib/intent-ai/phase48CapitalBondOps.js'], tests: ['test/intent-ai/phase48-capital-bond-probe.mjs'], requiredEvidence: ['declared-bond'] },
  { phase: 49, id: 'regulatory-reporting', title: 'Regulatory Reporting', implementation: 'implemented', source: ['src/lib/intent-ai/phase49RegulatoryReporting.js'], tests: ['test/intent-ai/phase49-regulatory-reporting-probe.mjs'], requiredEvidence: ['attested-filing', 'independent-counsel'] },
  { phase: 50, id: 'program-control', title: 'Program Control Plane', implementation: 'implemented', source: ['src/lib/intent-ai/phase50ProgramControl.js'], tests: ['test/intent-ai/phase50-program-control-probe.mjs'], requiredEvidence: ['launch-freeze-control', 'program-review'] }
]);

/* Phases 51–100: the remaining product arcs (live execution, memory, agent
   ecosystem, trust, risk, globalisation, durability and governance). Each row
   is backed by the module(s) exported from src/lib/intent-ai and a dedicated
   probe; the row publishes source+test presence and is gated by the same
   reviewed evidence as the rest of the release. */
const LATER_SPEC_PHASES = Object.freeze([
  { phase: 51, id: 'wallet-signing-runtime', title: 'Wallet Signing Runtime', implementation: 'implemented', source: ['src/lib/intent-ai/walletRuntime.js', 'src/lib/intent-ai/walletAdapter.js', 'src/lib/intent-ai/venueHealth.js', 'src/lib/intent-ai/sessionKeys.js'], tests: ['test/intent-ai/phase51-wallet-signing-probe.mjs'], requiredEvidence: [] },
  { phase: 52, id: 'live-quote-lock', title: 'Live Quote and Terms Lock', implementation: 'implemented', source: ['src/lib/intent-ai/liveQuote.js', 'src/lib/intent-ai/confirmationUI.js'], tests: ['test/intent-ai/phase52-live-quote-probe.mjs'], requiredEvidence: [] },
  { phase: 53, id: 'broadcast-tracking', title: 'Broadcast and Transaction Tracking', implementation: 'implemented', source: ['src/lib/intent-ai/broadcastAdapter.js', 'src/lib/intent-ai/reconciliation.js', 'src/lib/intent-ai/executionMonitor.js'], tests: ['test/intent-ai/phase53-broadcast-tracking-probe.mjs'], requiredEvidence: [] },
  { phase: 54, id: 'bridge-execution-gate', title: 'Bridge Execution Gate', implementation: 'implemented', source: ['src/lib/intent-ai/bridgeExecution.js', 'src/lib/intent-ai/venueHealth.js'], tests: ['test/intent-ai/phase54-bridge-execution-probe.mjs'], requiredEvidence: [] },
  { phase: 55, id: 'mev-shield', title: 'MEV Shield', implementation: 'implemented', source: ['src/lib/intent-ai/mevShield.js', 'src/lib/intent-ai/liveQuote.js'], tests: ['test/intent-ai/phase55-mev-shield-probe.mjs'], requiredEvidence: [] },
  { phase: 56, id: 'receipt-error-taxonomy', title: 'Receipt Error Taxonomy', implementation: 'implemented', source: ['src/lib/intent-ai/executionErrorTaxonomy.js', 'src/lib/intent-ai/humanAi.js', 'src/lib/intent-ai/permissions.js'], tests: ['test/intent-ai/phase56-receipt-taxonomy-probe.mjs'], requiredEvidence: [] },
  { phase: 57, id: 'live-dca', title: 'Live DCA Program', implementation: 'implemented', source: ['src/lib/intent-ai/liveDcaTrigger.js', 'src/lib/intent-ai/permissions.js'], tests: ['test/intent-ai/phase57-live-dca-probe.mjs'], requiredEvidence: [] },
  { phase: 58, id: 'live-market-regime', title: 'Live Market Regime', implementation: 'implemented', source: ['src/lib/intent-ai/liveMarketRegime.js'], tests: ['test/intent-ai/phase58-live-market-regime-probe.mjs'], requiredEvidence: [] },
  { phase: 59, id: 'alert-proposals', title: 'Alert Proposals', implementation: 'implemented', source: ['src/lib/intent-ai/alertProposals.js'], tests: ['test/intent-ai/phase59-alert-proposals-probe.mjs'], requiredEvidence: [] },
  { phase: 60, id: 'live-why', title: 'Live Why Transparency', implementation: 'implemented', source: ['src/lib/intent-ai/liveWhy.js'], tests: ['test/intent-ai/phase60-live-why-probe.mjs'], requiredEvidence: [] },
  { phase: 61, id: 'live-goal-progress', title: 'Live Goal Progress', implementation: 'implemented', source: ['src/lib/intent-ai/liveGoalProgress.js'], tests: ['test/intent-ai/phase61-live-goal-progress-probe.mjs'], requiredEvidence: [] },
  { phase: 62, id: 'honest-backtest', title: 'Honest Backtest', implementation: 'implemented', source: ['src/lib/intent-ai/honestBacktest.js'], tests: ['test/intent-ai/phase62-honest-backtest-probe.mjs'], requiredEvidence: [] },
  { phase: 63, id: 'session-persistence', title: 'Session Persistence', implementation: 'implemented', source: ['src/lib/intent-ai/sessionPersistence.js'], tests: ['test/intent-ai/phase63-session-persistence-probe.mjs'], requiredEvidence: [] },
  { phase: 64, id: 'cross-device-continuity', title: 'Cross-Device Continuity', implementation: 'implemented', source: ['src/lib/intent-ai/crossDeviceContinuity.js'], tests: ['test/intent-ai/phase64-cross-device-probe.mjs'], requiredEvidence: [] },
  { phase: 65, id: 'portfolio-ledger', title: 'Portfolio Ledger', implementation: 'implemented', source: ['src/lib/intent-ai/portfolioLedger.js'], tests: ['test/intent-ai/phase65-portfolio-ledger-probe.mjs'], requiredEvidence: [] },
  { phase: 66, id: 'consented-memory', title: 'Consented Memory', implementation: 'implemented', source: ['src/lib/intent-ai/consentedMemory.js'], tests: ['test/intent-ai/phase66-consented-memory-probe.mjs'], requiredEvidence: [] },
  { phase: 67, id: 'notifications-reauthorization', title: 'Notifications and Reauthorization', implementation: 'implemented', source: ['src/lib/intent-ai/intentNotifications.js'], tests: ['test/intent-ai/phase67-notifications-probe.mjs'], requiredEvidence: [] },
  { phase: 68, id: 'access-recovery', title: 'Access Recovery and Revocation', implementation: 'implemented', source: ['src/lib/intent-ai/accessRecovery.js'], tests: ['test/intent-ai/phase68-access-recovery-probe.mjs'], requiredEvidence: [] },
  { phase: 69, id: 'agent-protocol-v2', title: 'Agent Protocol v2', implementation: 'implemented', source: ['src/lib/intent-ai/agentHandshake.js'], tests: ['test/intent-ai/phase69-agent-protocol-v2-probe.mjs'], requiredEvidence: [] },
  { phase: 70, id: 'agent-escrow', title: 'Agent Escrow', implementation: 'implemented', source: ['src/lib/intent-ai/agentEscrow.js'], tests: ['test/intent-ai/phase70-agent-escrow-probe.mjs'], requiredEvidence: [] },
  { phase: 71, id: 'agent-sandbox-runtime', title: 'Agent Sandbox Runtime', implementation: 'implemented', source: ['src/lib/intent-ai/agentSandboxRuntime.js'], tests: ['test/intent-ai/phase71-agent-sandbox-probe.mjs'], requiredEvidence: [] },
  { phase: 72, id: 'agent-dispute-reputation', title: 'Agent Dispute and Reputation', implementation: 'implemented', source: ['src/lib/intent-ai/agentDispute.js', 'src/lib/intent-ai/agentScore.js'], tests: ['test/intent-ai/phase72-agent-dispute-probe.mjs'], requiredEvidence: [] },
  { phase: 73, id: 'live-venue-routing', title: 'Live Venue Routing', implementation: 'implemented', source: ['src/lib/intent-ai/liveVenueRouting.js'], tests: ['test/intent-ai/phase73-live-venue-routing-probe.mjs'], requiredEvidence: [] },
  { phase: 74, id: 'live-marketplace', title: 'Live Specialist Marketplace', implementation: 'implemented', source: ['src/lib/intent-ai/liveMarketplace.js'], tests: ['test/intent-ai/phase74-live-marketplace-probe.mjs'], requiredEvidence: [] },
  { phase: 75, id: 'onchain-receipt', title: 'On-Chain Receipt Anchor', implementation: 'implemented', source: ['src/lib/intent-ai/onchainReceipt.js'], tests: ['test/intent-ai/phase75-onchain-receipt-probe.mjs'], requiredEvidence: [] },
  { phase: 76, id: 'audit-timeline', title: 'Audit Timeline', implementation: 'implemented', source: ['src/lib/intent-ai/auditTimeline.js'], tests: ['test/intent-ai/phase76-audit-timeline-probe.mjs'], requiredEvidence: [] },
  { phase: 77, id: 'terms-diff', title: 'Terms Diff', implementation: 'implemented', source: ['src/lib/intent-ai/termsDiff.js'], tests: ['test/intent-ai/phase77-terms-diff-probe.mjs'], requiredEvidence: [] },
  { phase: 78, id: 'third-party-verification', title: 'Third-Party Verification', implementation: 'implemented', source: ['src/lib/intent-ai/thirdPartyVerification.js', 'src/lib/intent-ai/onchainReceipt.js'], tests: ['test/intent-ai/phase78-third-party-verification-probe.mjs'], requiredEvidence: [] },
  { phase: 79, id: 'bug-bounty', title: 'Bug Bounty', implementation: 'implemented', source: ['src/lib/intent-ai/bugBounty.js'], tests: ['test/intent-ai/phase79-bug-bounty-probe.mjs'], requiredEvidence: [] },
  { phase: 80, id: 'adaptive-risk', title: 'Adaptive Risk', implementation: 'implemented', source: ['src/lib/intent-ai/adaptiveRisk.js'], tests: ['test/intent-ai/phase80-adaptive-risk-probe.mjs'], requiredEvidence: [] },
  { phase: 81, id: 'asset-screening', title: 'Asset Screening', implementation: 'implemented', source: ['src/lib/intent-ai/assetScreening.js'], tests: ['test/intent-ai/phase81-asset-screening-probe.mjs'], requiredEvidence: [] },
  { phase: 82, id: 'address-shield', title: 'Address Shield', implementation: 'implemented', source: ['src/lib/intent-ai/addressShield.js'], tests: ['test/intent-ai/phase82-address-shield-probe.mjs'], requiredEvidence: [] },
  { phase: 83, id: 'approval-hygiene', title: 'Approval Hygiene', implementation: 'implemented', source: ['src/lib/intent-ai/approvalHygiene.js'], tests: ['test/intent-ai/phase83-approval-hygiene-probe.mjs'], requiredEvidence: [] },
  { phase: 84, id: 'simulation-gate', title: 'Presign Simulation Gate', implementation: 'implemented', source: ['src/lib/intent-ai/simulationGate.js'], tests: ['test/intent-ai/phase84-simulation-gate-probe.mjs'], requiredEvidence: [] },
  { phase: 85, id: 'regional-edge', title: 'Regional Edge', implementation: 'implemented', source: ['src/lib/intent-ai/regionalEdge.js'], tests: ['test/intent-ai/phase85-regional-edge-probe.mjs'], requiredEvidence: [] },
  { phase: 86, id: 'parser-locale-parity', title: 'Parser Locale Parity', implementation: 'implemented', source: ['src/lib/intent-ai/parserLocales.js'], tests: ['test/intent-ai/phase86-parser-locale-parity-probe.mjs'], requiredEvidence: [] },
  { phase: 87, id: 'regional-compliance', title: 'Regional Compliance', implementation: 'implemented', source: ['src/lib/intent-ai/regionalCompliance.js'], tests: ['test/intent-ai/phase87-regional-compliance-probe.mjs'], requiredEvidence: [] },
  { phase: 88, id: 'fiat-ramp-boundary', title: 'Fiat Ramp Boundary', implementation: 'implemented', source: ['src/lib/intent-ai/fiatRampBoundary.js'], tests: ['test/intent-ai/phase88-fiat-ramp-boundary-probe.mjs'], requiredEvidence: [] },
  { phase: 89, id: 'intent-chaos', title: 'Intent Chaos', implementation: 'implemented', source: ['src/lib/intent-ai/intentChaos.js'], tests: ['test/intent-ai/phase89-intent-chaos-probe.mjs'], requiredEvidence: [] },
  { phase: 90, id: 'fee-integrity', title: 'Fee Integrity', implementation: 'implemented', source: ['src/lib/intent-ai/feeIntegrity.js'], tests: ['test/intent-ai/phase90-fee-integrity-probe.mjs'], requiredEvidence: [] },
  { phase: 91, id: 'plan-governance', title: 'Plan Governance', implementation: 'implemented', source: ['src/lib/intent-ai/planGovernance.js'], tests: ['test/intent-ai/phase91-plan-governance-probe.mjs'], requiredEvidence: [] },
  { phase: 92, id: 'data-lifecycle', title: 'Data Lifecycle', implementation: 'implemented', source: ['src/lib/intent-ai/dataLifecycle.js'], tests: ['test/intent-ai/phase92-data-lifecycle-probe.mjs'], requiredEvidence: [] },
  { phase: 93, id: 'accessibility-audit', title: 'Accessibility Audit', implementation: 'implemented', source: ['src/lib/intent-ai/accessibilityAudit.js'], tests: ['test/intent-ai/phase93-accessibility-probe.mjs'], requiredEvidence: [] },
  { phase: 94, id: 'offline-queue', title: 'Offline Queue', implementation: 'implemented', source: ['src/lib/intent-ai/offlineQueue.js'], tests: ['test/intent-ai/phase94-offline-queue-probe.mjs'], requiredEvidence: [] },
  { phase: 95, id: 'public-api', title: 'Public API Surface', implementation: 'implemented', source: ['src/lib/intent-ai/publicApi.js'], tests: ['test/intent-ai/phase95-public-api-probe.mjs'], requiredEvidence: [] },
  { phase: 96, id: 'parameter-governance', title: 'Parameter Governance', implementation: 'implemented', source: ['src/lib/intent-ai/paramGovernance.js'], tests: ['test/intent-ai/phase96-param-governance-probe.mjs'], requiredEvidence: [] },
  { phase: 97, id: 'gradual-autonomy', title: 'Gradual Autonomy', implementation: 'implemented', source: ['src/lib/intent-ai/gradualAutonomy.js'], tests: ['test/intent-ai/phase97-gradual-autonomy-probe.mjs'], requiredEvidence: [] },
  { phase: 98, id: 'human-oversight', title: 'Human Oversight', implementation: 'implemented', source: ['src/lib/intent-ai/humanOversight.js'], tests: ['test/intent-ai/phase98-human-oversight-probe.mjs'], requiredEvidence: [] },
  { phase: 99, id: 'long-term-survival', title: 'Long-Term Survival', implementation: 'implemented', source: ['src/lib/intent-ai/longTermSurvival.js', 'src/lib/intent-ai/accessRecovery.js'], tests: ['test/intent-ai/phase99-long-term-survival-probe.mjs'], requiredEvidence: [] },
  { phase: 100, id: 'user-sovereignty', title: 'User Sovereignty', implementation: 'implemented', source: ['src/lib/intent-ai/userSovereignty.js', 'src/lib/intent-ai/dataLifecycle.js'], tests: ['test/intent-ai/phase100-user-sovereignty-probe.mjs'], requiredEvidence: [] },
  /* ── Phases 101–150: effectiveness wave (multi-venue profit engine,
     output locales, wallet/multichain verification, rail control plane) ── */
  { phase: 101, id: 'multi-venue-bridge', title: 'Multi-Venue Data Bridge (سهام · dYdX · فیوچرز · فارم)', implementation: 'implemented', source: ['server/multiVenue.js', 'src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 102, id: 'stocks-venue-adapter', title: 'Stocks Venue Adapter (Avantis equities)', implementation: 'implemented', source: ['server/multiVenue.js', 'server/avantis.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 103, id: 'dydx-global-adapter', title: 'dYdX Global Markets Adapter', implementation: 'implemented', source: ['server/multiVenue.js', 'server/dydx.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 104, id: 'futures-funding-adapter', title: 'Futures Funding Adapter (interval-aware APR)', implementation: 'implemented', source: ['server/multiVenue.js', 'server/perp.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 105, id: 'farm-yield-adapter', title: 'Farm Yield Adapter (safety-filtered)', implementation: 'implemented', source: ['server/multiVenue.js', 'server/yields.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 106, id: 'profit-target-intake', title: 'Customer Profit Target Intake (pct/usd)', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js', 'server/app.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 107, id: 'multi-venue-allocation', title: 'Multi-Venue Allocation Planner', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 108, id: 'reachability-honesty', title: 'Target Reachability Honesty (no leverage-stretching)', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 109, id: 'target-progress-tracking', title: 'Target Progress Tracking', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 110, id: 'venue-switch-suggestion', title: 'Venue Switch Suggestions (confirmation-gated)', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 111, id: 'plan-persistence', title: 'Plan Persistence (local-first)', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 112, id: 'plan-lifecycle', title: 'Plan Lifecycle (draft → confirmed → archived)', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 113, id: 'plan-risk-refresh', title: 'Plan Risk Re-Evaluation on Market Change', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 114, id: 'plan-confirmation-gate', title: 'Plan Confirmation Gate', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 115, id: 'plan-receipts', title: 'Honest Plan Receipts', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 116, id: 'plan-notifications', title: 'Plan Notifications', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs'], requiredEvidence: [] },
  { phase: 117, id: 'rail-pause-control', title: 'Rail Pause Control (real state machine)', implementation: 'implemented', source: ['src/lib/intent-ai/intentRailControls.js'], tests: ['test/intent-ai/phase117-rail-controls-probe.mjs'], requiredEvidence: [] },
  { phase: 118, id: 'rail-resume', title: 'Rail Resume و Auto-Release', implementation: 'implemented', source: ['src/lib/intent-ai/intentRailControls.js'], tests: ['test/intent-ai/phase117-rail-controls-probe.mjs'], requiredEvidence: [] },
  { phase: 119, id: 'rail-emergency-stop', title: 'Rail Emergency Stop (fail-closed, confirm-to-release)', implementation: 'implemented', source: ['src/lib/intent-ai/intentRailControls.js'], tests: ['test/intent-ai/phase117-rail-controls-probe.mjs'], requiredEvidence: [] },
  { phase: 120, id: 'rail-tamper-safe-restore', title: 'Rail Persistence (tamper → safest state)', implementation: 'implemented', source: ['src/lib/intent-ai/intentRailControls.js'], tests: ['test/intent-ai/phase117-rail-controls-probe.mjs'], requiredEvidence: [] },
  { phase: 121, id: 'output-locale-framework', title: 'Intent OS Output Locale Framework (12 languages)', implementation: 'implemented', source: ['src/lib/intent-ai/outputLocales.js'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 122, id: 'locale-number-formatting', title: 'Locale Number Formatting (digits, separators)', implementation: 'implemented', source: ['src/lib/intent-ai/outputLocales.js'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 123, id: 'plan-summaries-localized', title: 'Localized Plan Summaries', implementation: 'implemented', source: ['src/lib/intent-ai/outputLocales.js'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 124, id: 'progress-lines-localized', title: 'Localized Progress Lines', implementation: 'implemented', source: ['src/lib/intent-ai/outputLocales.js'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 125, id: 'honest-notes-localized', title: 'Honest Notes in 12 Languages (no guarantees)', implementation: 'implemented', source: ['src/lib/intent-ai/outputLocales.js'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 126, id: 'locale-fallback-marker', title: 'Locale Fallback with Visible (EN) Marker', implementation: 'implemented', source: ['src/lib/intent-ai/outputLocales.js'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 127, id: 'locale-coverage-report', title: 'Locale Coverage Parity Report', implementation: 'implemented', source: ['src/lib/intent-ai/outputLocales.js', 'server/app.js'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 128, id: 'intent-os-locale-wiring', title: 'Intent OS UI Locale Wiring', implementation: 'implemented', source: ['src/pages/IntentOS.jsx'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 129, id: 'localized-plan-flow', title: 'Localized Plan End-to-End Flow', implementation: 'implemented', source: ['src/pages/IntentOS.jsx', 'server/multiVenue.js'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 130, id: 'output-locale-probe', title: 'Output Locale Probe Coverage', implementation: 'implemented', source: ['src/lib/intent-ai/outputLocales.js'], tests: ['test/intent-ai/phase121-output-locales-probe.mjs'], requiredEvidence: [] },
  { phase: 131, id: 'evm-address-verification', title: 'EVM Wallet Address Verification (EIP-55)', implementation: 'implemented', source: ['src/lib/intent-ai/walletChainVerify.js'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 132, id: 'solana-address-verification', title: 'Solana Address Verification', implementation: 'implemented', source: ['src/lib/intent-ai/walletChainVerify.js'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 133, id: 'provider-kind-verification', title: 'Wallet Provider Kind Verification', implementation: 'implemented', source: ['src/lib/intent-ai/walletChainVerify.js'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 134, id: 'chain-registry-verification', title: 'Chain Registry Verification', implementation: 'implemented', source: ['src/lib/intent-ai/walletChainVerify.js'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 135, id: 'rpc-reachability-verification', title: 'RPC Reachability Verification', implementation: 'implemented', source: ['src/lib/intent-ai/walletChainVerify.js'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 136, id: 'balance-verification', title: 'Balance Verification', implementation: 'implemented', source: ['src/lib/intent-ai/walletChainVerify.js'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 137, id: 'multichain-coverage', title: 'Multichain Coverage Report', implementation: 'implemented', source: ['src/lib/intent-ai/walletChainVerify.js'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 138, id: 'wallet-security-posture', title: 'Wallet Security Posture (no raw credentials)', implementation: 'implemented', source: ['src/lib/intent-ai/walletChainVerify.js'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 139, id: 'verification-persistence', title: 'Verification Persistence', implementation: 'implemented', source: ['src/lib/intent-ai/walletChainVerify.js'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 140, id: 'verification-ui-row', title: 'Verification Row in Intent OS', implementation: 'implemented', source: ['src/pages/IntentOS.jsx'], tests: ['test/intent-ai/phase131-wallet-chain-probe.mjs'], requiredEvidence: [] },
  { phase: 141, id: 'horizontal-rail-layout', title: 'Horizontal Rail Layout (L1–L3 icons)', implementation: 'implemented', source: ['src/pages/IntentOS.jsx', 'src/lib/intent-ai/intentRailControls.js'], tests: ['test/intent-ai/phase141-rail-layout-probe.mjs'], requiredEvidence: [] },
  { phase: 142, id: 'rail-collapse', title: 'Rail Collapse Toggle (safety never collapses)', implementation: 'implemented', source: ['src/lib/intent-ai/intentRailControls.js', 'src/pages/IntentOS.jsx'], tests: ['test/intent-ai/phase117-rail-controls-probe.mjs'], requiredEvidence: [] },
  { phase: 143, id: 'human-agent-escalation', title: 'Human Agent Escalation', implementation: 'implemented', source: ['src/lib/intent-ai/intentRailControls.js', 'src/pages/IntentOS.jsx'], tests: ['test/intent-ai/phase117-rail-controls-probe.mjs'], requiredEvidence: [] },
  { phase: 144, id: 'rail-gated-compose', title: 'Rail-State Gated Compose (paused UI stops emitting)', implementation: 'implemented', source: ['src/lib/intent-ai/intentRailControls.js', 'src/pages/IntentOS.jsx'], tests: ['test/intent-ai/phase117-rail-controls-probe.mjs'], requiredEvidence: [] },
  { phase: 145, id: 'compact-professional-layout', title: 'Compact Professional Layout', implementation: 'implemented', source: ['src/pages/IntentOS.jsx'], tests: ['test/intent-ai/phase141-rail-layout-probe.mjs'], requiredEvidence: [] },
  { phase: 146, id: 'layout-spacing-system', title: 'Spacing و Density System', implementation: 'implemented', source: ['src/pages/IntentOS.jsx'], tests: ['test/intent-ai/phase141-rail-layout-probe.mjs'], requiredEvidence: [] },
  { phase: 147, id: 'rail-accessibility', title: 'Rail Accessibility (aria, contrast, touch targets)', implementation: 'implemented', source: ['src/pages/IntentOS.jsx'], tests: ['test/intent-ai/phase141-rail-layout-probe.mjs'], requiredEvidence: [] },
  { phase: 148, id: 'rail-cross-surface-sync', title: 'Rail State Cross-Surface Sync', implementation: 'implemented', source: ['src/lib/intent-ai/intentRailControls.js'], tests: ['test/intent-ai/phase117-rail-controls-probe.mjs'], requiredEvidence: [] },
  { phase: 149, id: 'rail-autonomy-interplay', title: 'Rail و Autonomy Interplay', implementation: 'implemented', source: ['src/lib/intent-ai/intentRailControls.js', 'src/lib/intent-ai/gradualAutonomy.js'], tests: ['test/intent-ai/phase117-rail-controls-probe.mjs'], requiredEvidence: [] },
  { phase: 150, id: 'effectiveness-self-audit', title: 'Effectiveness Self-Audit (usability + functionality pass)', implementation: 'implemented', source: ['src/lib/intent-ai/multiVenuePlanner.js', 'src/lib/intent-ai/outputLocales.js', 'src/lib/intent-ai/walletChainVerify.js', 'src/lib/intent-ai/intentRailControls.js'], tests: ['test/intent-ai/phase101-multi-venue-probe.mjs', 'test/intent-ai/phase117-rail-controls-probe.mjs', 'test/intent-ai/phase121-output-locales-probe.mjs', 'test/intent-ai/phase131-wallet-chain-probe.mjs', 'test/intent-ai/phase141-rail-layout-probe.mjs'], requiredEvidence: [] }
]);

/* Phases 151–200 are one reviewed bounded-autonomy control plane. Keeping the
   title registry data-driven avoids fifty near-identical status declarations;
   every row still publishes the exact shared source and probe. */
const AUTONOMY_PHASE_TITLES = Object.freeze([
  'Sanitized Recovery Journal', 'Device-local Job Persistence', 'Portable Recovery Export', 'Cross-device Recovery Import',
  'Recovery Corruption Guard', 'Failure Diagnosis', 'Alternative Discovery', 'Terms Recalculation Gate', 'Safe Preflight Retry',
  'Retry Exhaustion Limit', 'No Automatic Rebroadcast', 'Transaction Replacement Tracking', 'Spot Venue Capability Matrix',
  '0x Spot Adapter Boundary', 'Venue Health Filtering', 'Options Capability Disclosure', 'Single-chain Atomic Compiler',
  'Abort-all Atomic Policy', 'Cross-chain Atomicity Refusal', 'Atomic Simulation Gate', 'Portfolio Risk Policy',
  '20 Percent Risk Guard', 'Continuous Monitor Boundary', 'Rebalance Proposal Engine', 'No Fixed-profit Promise',
  'Pseudonymous Wallet Agent', 'Agent Signer Isolation', 'Agent Reliability Ranking', 'Recovery-resilience Scoring',
  'Agent Fail-closed Selection', 'Realised Profit Ledger Boundary', 'Positive Net-profit Calculation', 'Five Percent Performance Fee',
  'Zero Fee on Loss', 'Fee Consent Disclosure', 'Atomic Fee Collection Gate', 'Same-wallet Profit Destination',
  'Verified External Destination', 'One Final Wallet Confirmation', 'Non-custodial Settlement Proposal', 'CEX KYC Boundary',
  'Iran Sanctions Legal Gate', 'No KYC-bypass Policy', 'Compliant Venue Alternative', '21-kind Evidence Curriculum',
  'Personal Evidence Progress', 'Training-not-evidence Warning', 'Recovery and Risk Scenarios', 'Fee and Atomicity Scenarios',
  'Bounded Autonomy Self-audit'
]);

/* Phases 152 (flash-liquidity readiness) and 153 (cross-chain live pricing)
   carry dedicated probes beyond the shared autonomy recovery probe. */
const AUTONOMY_EXTRA_TESTS = Object.freeze({
  152: ['test/intent-ai/phase152-flash-liquidity-probe.mjs'],
  153: ['test/intent-ai/phase153-cross-chain-live-probe.mjs']
});

const AUTONOMY_SPEC_PHASES = Object.freeze(AUTONOMY_PHASE_TITLES.map((title, index) => ({
  phase: 151 + index,
  id: `bounded-autonomy-${151 + index}`,
  title,
  implementation: 'implemented',
  source: ['src/lib/intent-ai/autonomousIntentNetwork.js'],
  tests: ['test/intent-ai/phase151-autonomous-recovery-probe.mjs', ...(AUTONOMY_EXTRA_TESTS[151 + index] || [])],
  requiredEvidence: []
})));

/* Phase 210 — the Financial Intelligence Brain. One row that names the whole
   server/fios composition root plus its probes; the per-subsystem fidelity
   (implemented/configured/provider_available/runtime_ready/live) is published
   by test/intent-ai/phase210-financial-brain-probe.mjs and the /api/ai/health
   route, not fabricated here. The row follows the same launch-wide evidence
   gate as every phase ≥ 51: without the reviewed evidence it stays
   unavailable, never painted live. */
const FINANCIAL_INTELLIGENCE_PHASES = Object.freeze([
  {
    phase: 210,
    id: 'financial-intelligence-brain',
    title: 'Financial World Model و Strategy و Simulation و Decision و Learning',
    implementation: 'implemented',
    source: [
      'server/fios/index.js',
      'server/fios/worldModel.js',
      'server/fios/financialState.js',
      'server/fios/provenance.js',
      'server/fios/research.js',
      'server/fios/strategy.js',
      'server/fios/competition.js',
      'server/fios/simulation.js',
      'server/fios/decision.js',
      'server/fios/confidence.js',
      'server/fios/evidence.js',
      'server/fios/learning.js',
      'server/fios/genome.js',
      'server/fios/guardian.js',
      'server/fios/council.js',
      'server/fios/router.js'
    ],
    tests: [
      'test/fios/fios-core-probe.mjs',
      'test/fios/fios-intelligence-probe.mjs',
      'test/fios/fios-autonomy-probe.mjs',
      'test/fios/fios-api-probe.mjs',
      'test/intent-ai/phase210-financial-brain-probe.mjs'
    ],
    requiredEvidence: []
  },
  /* Phase 212 — Deep Intelligence (مغز تصمیم‌گیری): the macro transmission
     graph, the why engine, the personal financial profile, the evaluation
     loop, the domain agent council, goal scenarios, opportunity fit, the
     conversation state machine, the universal wallet context, the agent
     runtime and event-driven replanning — plus the AI-quality intent corpus.
     Every engine is ON by default (fios/flags.js Phase 212 policy). */
  {
    phase: 212,
    id: 'deep-intelligence-brain',
    title: 'Macro Graph و Why Engine و Agent Council و Personal Profile و Evaluation Loop و Event Replanning',
    implementation: 'implemented',
    source: [
      'server/fios/macroGraph.js',
      'server/fios/whyEngine.js',
      'server/fios/personalProfile.js',
      'server/fios/evaluation.js',
      'server/fios/agentCouncil.js',
      'server/fios/goalScenarios.js',
      'server/fios/opportunityFit.js',
      'server/fios/conversationState.js',
      'server/fios/walletContext.js',
      'server/fios/agentRuntimeOps.js',
      'server/fios/eventReplanning.js',
      'server/fios/goalReasoning.js',
      'server/fios/flags.js'
    ],
    tests: [
      'test/intent-ai/phase212-deep-intelligence-probe.mjs',
      'test/intent-ai/quality-corpus-probe.mjs'
    ],
    requiredEvidence: []
  },
  /* Phase 214 — Cross-Chain Route Intelligence: every bridge/swap plan
     carries the ranked candidate routes with per-dimension scores (total
     route cost, liquidity depth & price impact, est. time, historical
     success, bridge risk); missing data is UNKNOWN, never zero; the best
     route and why the others were rejected ride on the decision record and
     the whyEngine («این شبکه چون گاز کمتر و نقدینگی عمیق‌تر»). */
  {
    phase: 214,
    id: 'cross-chain-route-intelligence',
    title: 'Route Intelligence بین‌زنجیره‌ای — رتبه‌بندی مسیرهای پل روی ابعاد واقعی',
    implementation: 'implemented',
    source: [
      'server/fios/routeIntelligence.js',
      'server/fios/decision.js',
      'server/fios/whyEngine.js',
      'server/fios/router.js'
    ],
    tests: [
      'test/intent-ai/route-intelligence-probe.mjs'
    ],
    requiredEvidence: []
  },
  /* Phase 215 — RWA/stocks/forex/commodities in the decision engine: the
     same discovery → decision → why → scenarios loop as crypto, on the same
     opportunity contract. Execution only through a configured
     broker/off-ramp provider; unconfigured = the honest Persian refusal,
     never a simulated fill. */
  {
    phase: 215,
    id: 'traditional-assets-decision',
    title: 'RWA و سهام و فارکس و کالایی در چرخه‌ی کشف → تصمیم → چرا → سناریو',
    implementation: 'implemented',
    source: [
      'server/fios/traditionalAssets.js',
      'server/fios/agentCouncil.js',
      'server/fios/opportunityFit.js',
      'server/fios/goalScenarios.js',
      'server/fios/router.js'
    ],
    tests: [
      'test/intent-ai/traditional-assets-probe.mjs'
    ],
    requiredEvidence: []
  },
  /* Phase 216 — Lending adapters really implemented and enabled:
     compound-v3 (supply/borrow/withdraw), morpho, solana-lending behind the
     same BAD_ADDRESS/UNSUPPORTED_CHAIN/POOL_NOT_ALLOWED/TOKEN_NOT_ALLOWED
     gates; honest error codes on network failure, never a fake success. */
  {
    phase: 216,
    id: 'lending-adapters',
    title: 'آداپتورهای وام‌دهی Compound v3 و Morpho و Solana Lending فعال و واقعی',
    implementation: 'implemented',
    source: [
      'src/lib/lending-engine/adapter.js',
      'src/lib/lending-engine/index.js',
      'src/lib/lending-engine/networkConfig.js',
      'src/lib/defi/compoundV3Base.js',
      'src/lib/defi/compoundV3Lending.js',
      'src/lib/defi/morphoBlueBase.js'
    ],
    tests: [
      'test/intent-ai/lending-adapters-probe.mjs',
      'test/compound-defi.test.js',
      'test/morpho-defi.test.js'
    ],
    requiredEvidence: []
  },
  /* Phase 217 — Answer quality measured, and the order it earns:
     the escalation path recorded `qualityScore: 75` for every answer that was
     not a refusal, so `orderByHealth()` — which decides which provider is tried
     first — had no quality signal to compare and settled on arrival order.
     Answers are now scored against the question that produced them, the score
     is attached to the call it describes (not to the circuit), and health still
     decides whether while quality decides who. */
  {
    phase: 217,
    id: 'answer-quality',
    title: 'کیفیت پاسخ اندازه‌گیری می‌شود و ترتیب ارائه‌دهنده‌ها را تعیین می‌کند',
    implementation: 'implemented',
    source: [
      'server/aiAnswerQuality.js',
      'server/aiGateway.js',
      'server/aiCollaboration.js',
      'server/aiEscalation.js'
    ],
    tests: [
      'test/intent-ai/phase217-answer-quality-probe.mjs'
    ],
    requiredEvidence: []
  },
  /* Phase 218 — word boundaries that work in Persian:
     `\b` is defined against `\w = [A-Za-z0-9_]`, so every `\b`-anchored pattern
     next to a Persian letter matched NOTHING. Twenty-seven live patterns were
     dead, including the contradictory-order guard (a Persian "buy and sell the
     same thing" was accepted without the clarifying question) and the entire
     Persian typo dictionary. One Unicode-aware boundary module now backs them,
     and the probe sweeps the tree so a new `\b` fails CI instead of going quiet. */
  {
    phase: 218,
    id: 'multilingual-boundary',
    title: 'مرز واژه برای فارسی: \b روی حروف پارسی کار نمی‌کند و الگوها را مرده می‌کرد',
    implementation: 'implemented',
    source: [
      'src/lib/intent-ai/multilingualBoundary.js',
      'src/lib/intent-ai/os/intentUnderstandingEngine.js',
      'src/lib/intent-ai/intentKinds.js',
      'src/lib/intent-ai/orchestrator/centralBrain.js',
      'src/lib/intent-ai/flashLiquidity.js',
      'src/lib/intent-ai/chat/conversationRoute.js',
      'server/aiQuestionShape.js',
      'server/aiEscalation.js',
      'server/aiInternalReasoner.js',
      'server/fios/goalReasoning.js'
    ],
    tests: [
      'test/intent-ai/phase218-multilingual-boundary-probe.mjs',
      'test/intent-ai/phase218-behaviour-deltas-probe.mjs'
    ],
    requiredEvidence: []
  }
]);

/* Phases 201–209 + 211 — the Intent OS intelligence upgrades. Each row names
   the real module plus the probe files that exercise it (logic and mounted
   panel). Like every phase ≥ 51, the launch-wide evidence gate decides
   operational/live — these rows never paint themselves live. */
const INTENT_OS_UPGRADE_PHASES = Object.freeze([
  {
    phase: 201,
    id: 'taught-memory',
    title: 'Taught Memory (user-taught facts: teach/recall/forget)',
    implementation: 'implemented',
    source: ['src/lib/intent-ai/taughtMemory.js'],
    tests: [
      'test/intent-ai/phase201-207-upgrade-probe.mjs',
      'test/intent-ai/phase201-ai-panel-upgrade-probe.jsx'
    ],
    requiredEvidence: []
  },
  {
    phase: 202,
    id: 'external-agent-voice',
    title: 'External Agent Voice (persona routing, honest no-data)',
    implementation: 'implemented',
    source: ['src/lib/intent-ai/externalAgentVoice.js'],
    tests: ['test/intent-ai/phase201-207-upgrade-probe.mjs'],
    requiredEvidence: []
  },
  {
    phase: 203,
    id: 'first-party-agent-catalog',
    title: 'First-party Agent Catalog (market analyst + risk auditor)',
    implementation: 'implemented',
    source: ['server/app.js'],
    tests: ['test/intent-ai/phase201-207-upgrade-probe.mjs'],
    requiredEvidence: []
  },
  {
    phase: 204,
    id: 'upgrade4-intent-understanding',
    title: 'Upgrade 4 — Intent Understanding (understanding + confidence + session)',
    implementation: 'implemented',
    source: [
      'src/lib/intent-ai/os/intentUnderstandingEngine.js',
      'src/lib/intent-ai/os/intentUnderstanding.js',
      'src/lib/intent-ai/os/confidenceEngine.js',
      'src/lib/intent-ai/os/humanResponse.js',
      'src/lib/intent-ai/os/intentSession.js',
      'server/aiLearning.js',
      'server/aiConsensus.js'
    ],
    tests: ['test/intent-ai/phase204-upgrade4-intent-intelligence-probe.mjs'],
    requiredEvidence: []
  },
  {
    phase: 205,
    id: 'upgrade5-collaborative-intelligence',
    title: 'Upgrade 5 — Collaborative Intelligence (multi-agent sessions)',
    implementation: 'implemented',
    source: [
      'server/aiCollaboration.js',
      'src/lib/intent-ai/collaborationSession.js'
    ],
    tests: ['test/intent-ai/upgrade5-collaborative-intelligence-probe.mjs'],
    requiredEvidence: []
  },
  {
    phase: 206,
    id: 'upgrade6-stateful-os',
    title: 'Upgrade 6 — Stateful OS (conversation state + slot filling)',
    implementation: 'implemented',
    source: [
      'src/lib/intent-ai/os/upgrade6/index.js',
      'src/lib/intent-ai/os/upgrade6/conversationState.js',
      'src/lib/intent-ai/os/upgrade6/slotFillingEngine.js'
    ],
    tests: ['test/intent-ai/upgrade6-stateful-os-probe.mjs'],
    requiredEvidence: []
  },
  {
    phase: 207,
    id: 'upgrade7-deep-intelligence',
    title: 'Upgrade 7 — Deep Intent (graph + planner + agent mesh)',
    implementation: 'implemented',
    source: [
      'src/lib/intent-ai/os/upgrade7/index.js',
      'src/lib/intent-ai/os/upgrade7/deepIntent.js',
      'src/lib/intent-ai/os/upgrade7/intentGraph.js',
      'src/lib/intent-ai/os/upgrade7/planner.js'
    ],
    tests: ['test/intent-ai/upgrade7-intelligence-probe.mjs'],
    requiredEvidence: []
  },
  {
    phase: 208,
    id: 'upgrade8-orchestration',
    title: 'Upgrade 8 — Orchestration (controller + goals + questions)',
    implementation: 'implemented',
    source: [
      'src/lib/intent-ai/os/upgrade8/index.js',
      'src/lib/intent-ai/os/upgrade8/controller.js',
      'src/lib/intent-ai/os/upgrade8/goalEngine.js',
      'src/lib/intent-ai/os/upgrade8/questionEngine.js'
    ],
    tests: [
      'test/intent-ai/upgrade8-scenario-probe.mjs',
      'test/intent-ai/upgrade8-golden-scenarios.mjs',
      'test/intent-ai/upgrade8-state-api-probe.mjs'
    ],
    requiredEvidence: []
  },
  {
    phase: 209,
    id: 'command-deck',
    title: 'Command Deck (AI Control panel + automation plans)',
    implementation: 'implemented',
    source: [
      'src/components/IntentAIPanel.jsx',
      'src/lib/intent-ai/commandCenter.js'
    ],
    /* ── TWO PROBES, AND WHY ────────────────────────────────────────────
     *
     * The `.jsx` one mounts `IntentAIPanel` in jsdom and taps 30 assertions
     * through the real DOM. It is the right test for the RENDERING and it
     * still runs in a checkout.
     *
     * It cannot run in production: a Vercel function has no devDependencies
     * and no 60 seconds for a 316-line mounted component. With only the
     * `.jsx`, phase 209 was the one arc that could never be measured by the
     * daily cron, and stayed `unmeasured` while every other arc went live.
     *
     * The `.mjs` one measures the same phase's LOGIC — the firewall, the
     * signature invariant, the hand-off stages, the automation authority
     * flags — through `commandCenter.js`, which is dependency-free and loads
     * under plain Node. `probeFilesFor()` prefers a `.mjs` when the phase has
     * one, so the cron now measures 209 in production, and the DOM probe
     * still runs wherever a DOM exists.
     *
     * Neither probe replaces the other: one answers "does it render", the
     * other answers "is the money policy what it claims". */
    tests: [
      'test/intent-ai/phase209-command-deck-logic-probe.mjs',
      'test/intent-ai/phase209-command-deck-probe.jsx'
    ],
    requiredEvidence: []
  },
  {
    phase: 211,
    id: 'global-intelligence',
    title: 'Global Intelligence (macro intel + cross-asset + briefing)',
    implementation: 'implemented',
    source: [
      'server/fios/globalIntel.js',
      'server/fios/crossAsset.js',
      'server/fios/briefing.js',
      'src/components/ai/AiGlobalIntelligence.jsx'
    ],
    tests: [
      'test/intent-ai/phase211-global-intelligence-probe.mjs',
      'test/intent-ai/phase211-routes-inventory-probe.mjs',
      'test/intent-ai/phase211-ai-global-panel-probe.jsx'
    ],
    requiredEvidence: []
  }
]);

/* Phase 51+ rows: source and probe presence are published; the launch-wide
   evidence gate decides operational/live. Working-group fidelity (per-check
   digests and third-party provider gaps) is published by the later-phase
   probe, not fabricated per row here. */
export const SPEC_PHASES = Object.freeze([...BASE_SPEC_PHASES, ...LATER_SPEC_PHASES, ...AUTONOMY_SPEC_PHASES, ...INTENT_OS_UPGRADE_PHASES, ...FINANCIAL_INTELLIGENCE_PHASES]);

/**
 * True when every specification row has its implementation sources AND its
 * probe files present on disk. Used as the program-completeness fact for
 * control plane 50 — a static, verifiable property of this checkout.
 */
export function specImplementationComplete() {
  return SPEC_PHASES.length > 0 && SPEC_PHASES.every(
    (phase) => phase.source.every(sourceExists) && phase.tests.every(sourceExists)
  );
}
