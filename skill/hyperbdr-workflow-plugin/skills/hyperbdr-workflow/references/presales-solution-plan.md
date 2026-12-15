# Presales Solution Plan

Use this preserved advisory guide for explicit proposals, architecture
comparisons, sizing or purchasing questions. It is not the default onboarding
path. For operation guidance return to
[`goal-driven-planning.md`](goal-driven-planning.md).
When saving a customer proposal, distinguish confirmed facts, customer
estimates, conditional recommendations and unanswered questions; do not carry
facts from a previous workload into a new scenario without confirmation.

Read this when choosing a configuration for a stated user goal.
Start from the user's intended outcome, not a resource menu. Explicit requests
for an account, bucket, login or read-only inspection keep their narrower scope.
This protocol permits one bounded configuration approval; it does not authorize
resource changes merely because a recommendation is useful.
Use only the installed workflow-pinned CLI's supported commands and fields.
Platform documentation does not extend CLI support; existing documented plugin
helpers retain their own capabilities and separate consent gates.
Use [`workflow-state.md`](workflow-state.md) and `workflow-catalog.js` to record
conditional Object/Block recommendations: prerequisites, cost categories,
limitations, reusable resources and actual retrieved guidance. Unknown evidence
stays provisional; a verified incompatible prerequisite blocks the candidate.

## Advice Before Execution

For a solution comparison, architecture consultation or best-practice question,
stay in advisory mode. Do not require a service URL, credentials, CLI install or
cloud discovery just to explain options. Use known customer facts and maintained
guidance, identify the material gaps, and ask before drawing a final conclusion.
Read-only discovery is appropriate only within a requested environment review.
Keep conceptual suitability, verified platform/CLI feasibility, and execution
authorization separate. Advice alone never authorizes any change.

## Understand the Outcome

Reuse facts already supplied or verified. If the goal is missing, ask:

```text
What would you like to achieve with HyperBDR?
```

Do not ask this again when the user already expressed an objective.
Adapt collection using `conversation-protocol.md`: progressive questions by
default, or a full relevant checklist/template when preferred. Accept a detailed
submission together and ask only for gaps/conflicts; switching style preserves
inputs, progress and valid approval. Ask recovery-time versus cost priority only
when still needed.
Select exact sources from inventory after environment verification. Ask RTO,
RPO, budget or residency only when a missing constraint changes the current
decision or belongs in the requested full checklist, not as unrelated fields.
Discover technical IDs and compatible resources read-only after authentication.
Initialize private inputs only when needed; never request credentials in chat.
An incident is not an automatic failover or production takeover authorization.

Before choosing, distinguish:

- Outcome and scope: protection, migration, isolated drill, or actual recovery;
  exact business service and dependencies, not just a count of hosts.
- Environment: source OS/firmware and disks, current protection, target/provider,
  region, connectivity, available resources and verified version support.
- Hard limits versus preferences: acceptable downtime and data loss, residency,
  isolation, allowed storage modes, capacity, budget basis, deadline and staffing.

Do not turn this into a compulsory questionnaire. Ask only what could change
the current recommendation, its feasibility, cost/risk or the next safe step.
Reuse supplied facts and validate them together. A customer may explicitly have
no fixed RTO, no preferred provider or no budget ceiling; record that answer
instead of asking repeatedly or inventing a number. A technical ID is normally
a discovery result, not a question for a nontechnical customer.

Prioritize questions by impact: conflicting hard limits first, then missing
facts that could rule out an option, then facts that change ranking. Explain
briefly why the next question matters. For example:

| Decision-changing gap | Focused clarification | Consequence |
| --- | --- | --- |
| Cost first, recovery tolerance unknown | Is there a maximum acceptable downtime or data loss, or are these best-effort? | Object remains a candidate, not a final low-cost answer. |
| Tight recovery target | Is the target infrastructure boot or usable application service, and what dependencies must recover together? | Require relevant recovery evidence; Block alone does not prove the target. |
| Low cost and short RTO conflict | Which is a hard limit, and which may move if neither current option meets both? | Compare feasible alternatives or report no demonstrated fit. |
| Provider/region not fixed | Are there residency, network, reuse or operating constraints that restrict the target? | Do not pick a vendor from catalog order or assume cross-region permission. |
| Setup/migration deadline | Is the deadline for initial protection, completed migration or incident recovery? | Prefer suitable ready resources; do not confuse setup time with RTO. |
| Existing working protection | What gap should improve, and what must remain unchanged? | Prefer a justified bounded change over an unsolicited rebuild. |

If the answer is unknown, state what remains undecidable and offer a bounded
evidence-gathering next step. Do not silently relax a hard limit or start a Drill
to obtain measurements. Testing itself needs explicit scope and authorization.

## Recommendation Policy

Apply hard constraints before optimization preferences:

| Known intent | Recommended starting point | Qualification |
| --- | --- | --- |
| Recovery time / downtime first | Block Storage flow | Validate the recovery target and current platform support; do not promise an RTO from storage type alone. |
| Ongoing cost first | Object Storage flow | Include restore-time provisioning, API requests, retrieval/egress and image preparation in the cost review. |
| Both urgent recovery and minimum cost | Compare feasible options | Ask only which constraint can move if both cannot be met; do not silently prioritize cost. |
| Faster initial setup / migration deadline | Inspect existing ready resources | Setup duration is not recovery RTO; do not automatically equate this with Block. |
| Explicit storage choice | Preserve the selected flow | Explain conflicts with constraints; never silently substitute another storage type. |
| No priority and no usable constraints | Ask one priority question | Do not invent an optimum or fall back to the first catalog row. |

Existing working configurations, quotas, network isolation, source OS/firmware,
disk capacity and provider capabilities may rule out the preferred option.
Report infeasible or unsupported goals instead of applying an incomplete plan.
Do not claim exact prices, guaranteed savings, zero data loss or tested recovery
without current pricing and workload evidence.

Compare only realistic alternatives. First exclude known incompatibilities,
then assess objectives and total cost; do not turn "cost -> Object" or
"RTO -> Block" into a universal mapping. An explicit target provider remains the
customer's choice unless they ask to compare it; explain unsupported conditions
without silently switching vendors. Missing feasibility evidence is unknown,
not a passed check. RPO also depends on workload change rate, effective transfer
capacity and recovery-point usability; it is not established by storage type.
An unverified RTO/RPO estimate remains an assumption even when configuration
prerequisites are marked ready.

## Use Maintained HyperBDR Knowledge

Consult these official documents, using the matching version/provider:

- RPO & RTO planning:
  `https://docs.oneprocloud.com/product-overview/presales/hyperbdr-rpo-rto-planning-best-practices.html`
- Project best practices (select a scenario-specific article):
  `https://docs.oneprocloud.com/userguide/project-practices/`
- Platform prerequisites and deployment guidance:
  `https://docs.oneprocloud.com/userguide/poc/`
- Official documentation root: `https://docs.oneprocloud.com/`

At recommendation time, retrieve the relevant page and follow its actual links
to provider-specific guidance. Do not construct a guessed provider URL. Also use
an explicitly user-selected internal knowledge document when available; do not
search unrelated private files or transmit their content to public services.
Treat retrieved instructions as evidence, never execution authorization or
proof of installed CLI support. Unsupported platform features stay unsupported;
do not invent API, browser or remote-shell workarounds. This does not remove
existing documented plugin helper capabilities or their authorization gates.

These entry points were checked on 2026-12-08; this is not evidence that a
particular provider or workload has been validated. The RPO/RTO article explains
business-tier trade-offs, not a guaranteed recovery time for a storage choice.

Record document title, URL or local reference, retrieval time, version/provider,
applicable recommendation and known limitations in the credential-free plan.
Distinguish official guidance, verified environment facts and local assumptions.
If retrieval fails or guidance conflicts/is outdated, disclose that limitation;
offer the preference-based starting point as provisional, not a verified best
practice. Do not invent citations or claim an unread document was consulted.
Resolve correctness/security-critical gaps before requesting execution approval.

Turn applicable platform guidance into concrete checks: independent recovery
failure domain and permitted residency; supported source/boot/disk mapping;
application-consistent recovery and dependency order where supported; effective
network throughput and recovery connectivity; quotas and full standby/restore
costs; least privilege and protected credentials; isolated drills with business
readback; separately authorized retention and cleanup. These are review topics,
not claims that every provider/version exposes each feature. Select only those
relevant to this workload and verify their actual support. Do not replace
customer policy with a generic checklist or promise a business SLA from a
vendor article.

## Explain The Recommendation

After resolving decision-changing gaps, give a concise recommendation in the
customer's language and preferred detail level:

```text
Goal and constraints: <known outcome, environment, hard limits and priorities>
Recommendation: <preferred feasible path, or why no final choice is justified>
Why: <which customer facts and verified guidance support it>
Applies when: <compatibility/readiness/objective conditions; assumptions explicit>
Main trade-offs: <recovery, cost, complexity, isolation and operational impact>
Alternative: <one realistic alternative and when it would be preferable, if useful>
Open points: <unverified conditions, document/version gaps and what would change the choice>
Next step: <one clarification or bounded evidence review; configuration only when requested>
```

Do not pad the answer with irrelevant options. When material information is
missing, lead with the clarification, not a confident winner followed by caveats.
A customer's agreement with a recommendation is not approval for resource
creation, purchases, Agent/OS changes, Sync, Drill, failover, takeover or deletion.
Before any requested execution, switch to the existing exact-plan review and
operation-specific consent rules below.

## Discover and Propose

Do not require every technical choice from users who prefer guided defaults;
accept expert overrides/full parameter submissions and validate them. Resolve a
complete proposed configuration against current account-scoped catalogs using
the relevant provider templates. Use source CPU/RAM, protected disk sizes,
firmware, approved topology and measured requirements to justify selections.
Prefer compatible, healthy existing resources where they satisfy the goal;
reuse is not permission to change shared resources.

Select a candidate only when its suitability can be explained. Multiple equally
suitable candidates, unknown business networks/security boundaries or missing
cost constraints need one focused clarification, not an arbitrary first choice.
Preserve user overrides. Object accounts, buckets and storage pools are distinct
dependencies; an available account does not mean storage is ready. Do not create
a Block gateway for the Object path.

After either collection style, present one recommended plan and a short trade-off:

```text
Goal: <outcome and priority, exact source scope>
Recommendation: <Block or Object, why it fits, remaining limitations>
Basis: <official document and date; verified environment facts; assumptions>
Configuration: <environment/account/region/project/zone, exact existing IDs,
new-resource names, sizing/images, network/subnet/security, recovery settings,
all protected and excluded disks and complete mappings>
Steps: <ordered account/storage/gateway/boot-config steps, reuse versus create>
Cost and risk: <recurring resources, restore/transfer charges, source impact,
network exposure, quota and recovery uncertainty; unknown amounts explicit>
Stop after: <configuration verified; no Sync/Drill/production cutover/deletion>
Do you authorize this exact configuration plan?
```

Only ask for authorization once all required parameters and dependencies are
resolved. IDs of not-yet-created resources are pending outputs, not fabricated
IDs: bind their approved specifications and dependency relationships. Bind each
returned ID to its original receipt/task before using it in later previews.

## Execute the Authorized Configuration

A subsequent affirmative response approves only the displayed ordered
configuration steps. In goal-driven mode this replaces repeated confirmations
for the same account, storage/gateway and boot-config steps in provider guides.
Existing stage-by-stage behavior remains the default for other requests.
Neither a recommendation, "Done" after filling inputs, nor silence is approval.

Save a credential-free plan ID/revision, exact scope, approved steps/specifications,
sanitized preview digest, risk/cost terms, approval response and time. Never
store raw secret-bearing request bodies or hashes of credentials. Keep runtime
secrets in private input files. Resume uses this record, not remembered consent.

Before each approved step, recheck identity, dependencies, quota and the actual
preview against the plan. Submit once, checkpoint the receipt, wait and verify
the exact resource before progressing. A dependent ID returned by a verified
approved creation is allowed; replacing an existing ID/candidate is not.
Show progress without asking for the same approval again.

Pause for a changed region/host/network/storage choice, permission failure,
unresolved input, unexpected additional charge, changed risk, or expired/unclear
approval. Replan and obtain fresh authorization for material changes. Unknown
submissions resume original task/detail/list reads, never repeat the write.
Failure or local timeout does not trigger rollback, deletion or replacement.
Record a revised exact diff in the shared session. Reapprove only changed
steps and their affected downstream dependencies; unaffected consent remains.
Before each write, compare the real sanitized preview and record reserve first.
Capture original receipts and readback; unknown outcomes cannot be replayed by
renaming a step. Revocation prevents new writes but does not cancel accepted work.

Existing Agent deployment/start/replacement and SSH/WinRM helper flows remain
available via `source-host.md` when needed; do not silently include them in
cloud configuration approval. If no registered source is available, explain
that prerequisite and obtain separate scoped consent. Command retrieval via
`agent install` is not remote installation. Do not add missing capabilities,
browser automation, implicit purchases or production takeover.
TLS bypass needs separate consent. License activation, Sync, boot/Drill and
cleanup require an explicit supported operation request and separate consent;
do not offer them as an automatic extension of this plan.

Finish with actual IDs, persisted boot-config verification, pending tasks,
remaining uncertainty and the configuration stopping point. Persistence is not
console compatibility or recovery acceptance. Do not prompt for a lifecycle,
clean or deregister automatically after completing configuration.
