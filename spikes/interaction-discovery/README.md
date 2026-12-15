# Interaction discovery experiment

Status: exploratory comparison; two independent source-discovery probes, not an authoring benchmark.

Both probes received the same searchable country-field requirements: labels displayed, codes committed, keyboard navigation, separate draft and durable generating state, live option updates, and cleanup. One received the additional cue that this experimental environment supports Zag. Neither implemented its proposal or ran browser tests. The reports preserve what each could establish from source inspection.

| Probe | Discovery result | Work still needed |
| --- | --- | --- |
| [[native/REPORT|Native vocabulary]] | Found Picker, gallery Combobox and Command; Command supplied the closest reusable interaction model | Compose dismissal, highlight reconciliation, instance IDs and Enter/form ownership; qualify the composition in a browser |
| [[zag/REPORT|Zag cue]] | Followed the docs index directly to the experimental adapter and reused the known combobox API | Add filtering and qualify collection/selection synchronization; resolve the trusted producer contract before production adoption |

The brand cue led to the intended reusable interaction engine without providing its location. That supports the discoverability hypothesis. It does not show that an LLM writes correct applications more often or faster: there was one probe per condition, the Zag adapter already existed, and neither proposal was an implementation. The native probe also found useful existing components and identified genuine limits instead of inventing APIs.

The practical distinction is behavioral reuse. A different template syntax would still leave dismissal, keyboard ownership, highlight reconciliation and cleanup to the application author. Zag supplies much of that behavior, with a cost: a trusted DOM-capable dependency and transient state outside the application's recorded data. The [[../zag-interaction/README|executable integration experiment]] measures that tradeoff separately from these discovery reports.

Keep the discovery reports as observations of the inspected baseline. Later adapter changes do not retroactively make their proposals tested, or their identified gaps incorrect.

[[producer-boundary|The producer-boundary investigation]] separates the current custom-event inventory gap from the input/output enforcement needed for a trusted component contract. Existing native checks ignore this fixture's custom handler; they neither certify it nor explicitly reject it.
