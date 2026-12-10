/**
 * useRueckgabeErfassenFlow — the plumbing of the flow « Rückgabe erfassen », generated from the plan.
 *
 * Changes `verleihvorgaenge`: the record to change is picked (`flow.pick('verleihvorgaenge')`), the form is prefilled with its values; asks `bemerkungen`, `zustand_rueckgabe`; sets `status`, `tatsaechliche_rueckgabe` itself.
Changes `skateboards`: the record to change is picked (`flow.pick('skateboards')`), the form is prefilled with its values; ; sets `verfuegbar` itself.
 * The hook OWNS: the form(s) with exactly these fields and the plan's required
 * ingredients, one record search per picked field (columns and filter from
 * the plan), and the submit plan with its fixed and derived values. A page
 * that only calls `flow.submit.run()` cannot write a field the plan does not
 * know — there is no way to spell it.
 *
 * YOU decide what a person notices, through the options:
 *   steps     which wizard step asks which field (default: one step per pick,
 *             then one for the typed fields, then "Prüfen" = step 4)
 *   items     how a search hit is displayed per pick (title, subtitle, status …)
 *   initial   prefills for typed fields
 *   messages  the sentence for an empty required field, per field
 *
 *   const flow = useRueckgabeErfassenFlow({
 *     steps: { verleihvorgaenge: 1, skateboards: 2, bemerkungen: 3, zustand_rueckgabe: 3 },
 *     items: { verleihvorgaenge: r => ({ id: r.id, title: fieldText(r, 'bemerkungen') }) },
 *   });
 *   <IntentWizardShell forms={flow.forms} draftKey={flow.draftKey} …>
 *     // the record this flow changes: <EntitySelectStep {...flow.picks.verleihvorgaenge.select} {...flow.pick('verleihvorgaenge')} />
 *     // the record this flow changes: <EntitySelectStep {...flow.picks.skateboards.select} {...flow.pick('skateboards')} />
 *     <Bound form={flow.forms.verleihvorgaenge} name="bemerkungen" />
 *     <Bound form={flow.forms.verleihvorgaenge} name="zustand_rueckgabe" />
 *     <StepNav onNext={() => flow.validateStep(n)} />
 *     {!flow.submit.done && <SummaryStep forms={flow.formList} submit={flow.submit} />}
 *     {flow.submit.result && <SuccessStep result={flow.submit.result} forms={flow.formList} submit={flow.submit} />}
 *   </IntentWizardShell>
 */
import { useEffect, useRef, useState } from 'react';
import { readJourneyExtra, writeJourneyExtra } from '@/lib/journey/draft';
import { DOOR_PARENTS, nounOne } from '@/config/plan';
import { syncDoorsAfterWrite } from '@/lib/publicDoors';
import {
  useStepForm, useJourneySubmit, useRecordSearch,
  fieldText, fieldLookup, fieldLookups, fieldNumber, fieldDate, fieldRef,
  todayIso, nowIso, isEmptyValue, policyFixedValue, withPickPolicy, usePolicyVersion, refFilter, combineFilters,  type StepForm, type JourneyRecord, type RefContext, type SelectItemLike, type FormValues, type PlanStep, type PlanContext, type SummaryItem,} from '@/lib/journey';
import { servicePort } from '@/services/journeyPort';
import { readOnly } from '@/lib/journey/port';
import { requestWizardStep } from '@/lib/journey/useStepForm';
import { reportReadFailure } from '@/lib/journey/readFailures';
import { pickHint, whereSentence, type PickWhere } from '@/lib/journey/policy';
import { labelOf, optionsOf, type EntityKey } from '@/lib/journey/rules';
import { entityLabel } from '@/lib/journey/rules';

export type RueckgabeErfassenFieldKey = 'bemerkungen' | 'skateboards' | 'verleihvorgaenge' | 'zustand_rueckgabe';

export interface RueckgabeErfassenForms {
  verleihvorgaenge: StepForm<'verleihvorgaenge'>;
  skateboards: StepForm<'skateboards'>;
}

// Alias so the option generics stay readable.
type Key = RueckgabeErfassenFieldKey;

export interface RueckgabeErfassenFlowOptions {
  /** field → wizard step that asks it; drives „Ändern“ links and answer chips. */
  steps?: Partial<Record<Key, number>>;
  initial?: Partial<Record<Key, unknown>>;
  messages?: Partial<Record<Key, string>>;
  /** How a search hit reads — the card's title/subtitle/status per pick. */
  items?: {
    verleihvorgaenge?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
    skateboards?: (record: JourneyRecord, ctx: RefContext) => SelectItemLike;
  };
  /** A page-side narrowing per pick, on top of the plan's filter (J-3): the
   *  questions of the picked event, the open ones — `r => fieldRef(r, 'veranstaltung') === eventId`. */
  where?: {
    verleihvorgaenge?: (record: JourneyRecord) => boolean;
    skateboards?: (record: JourneyRecord) => boolean;
  };
  /** The plan's checks BEFORE the write (custom-block spec, step 2: they had no way into the send — the page may
   *  not call useJourneySubmit next to its hook): fresh reads, the sentence that refuses, or null. */
  check?: (ctx: PlanContext) => Promise<string | null | undefined> | string | null | undefined;
}

const DEFAULT_STEPS: Record<string, number> = {"bemerkungen": 3, "skateboards": 2, "verleihvorgaenge": 1, "zustand_rueckgabe": 3};
/** The door a page of this flow reads through — one stable object, no write on it. */
const flowReadPort = readOnly(servicePort);

export const RUECKGABEERFASSEN_REVIEW_STEP = 4;

function fromPick<T>(pick: { recordOf(id: string): JourneyRecord | undefined }, form: StepForm, field: string, read: (r: JourneyRecord) => T): T | undefined {
  const id = form.get(field);
  const rec = typeof id === 'string' && id ? pick.recordOf(id) : undefined;
  return rec ? read(rec) : undefined;
}
// local calendar day — the ISO-string of a Date is UTC and flips the date in the evening (J-7)
function isoDaysFromToday(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Returns T, not Partial<T>: a Record's index signature is already "maybe
// absent", and Partial<Record<string, string>> does not assign to the
// Record<string, string> useStepForm wants (tsc, live 23.09.2026 — eight
// errors, one per hook, caught only in the sandbox build).
function only<T extends Record<string, unknown>>(obj: T | undefined, keys: string[]): T | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of keys) if (k in obj) out[k] = obj[k];
  return out as T;
}

function hasValues(form: StepForm): boolean {
  return form.keys.some(k => !isEmptyValue(form.values[k]));
}
// The picked record as `?record=<id>` in the address — a reload or a shared
// address opens the flow on the same record (J-8). replaceState: no navigation.
function mirrorRecordParam(id: string | null): void {
  try {
    const [base, query = ''] = window.location.hash.split('?');
    const q = new URLSearchParams(query);
    if (id) q.set('record', id); else q.delete('record');
    const qs = q.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}${base}${qs ? `?${qs}` : ''}`);
  } catch {
    /* ignore */
  }
}

export function useRueckgabeErfassenFlow(options: RueckgabeErfassenFlowOptions = {}) {
  const steps = { ...DEFAULT_STEPS, ...(options.steps ?? {}) } as Record<string, number>;
  const [verleihvorgaengeTargetId, setVerleihvorgaengeTargetId] = useState<string | null>(null);
  const [skateboardsTargetId, setSkateboardsTargetId] = useState<string | null>(null);
  const verleihvorgaenge = useStepForm('verleihvorgaenge', {
    fields: ["bemerkungen", "zustand_rueckgabe"],
    steps: only(steps, ["bemerkungen", "zustand_rueckgabe"]) as Record<string, number>,
    initial: only(options.initial as FormValues | undefined, ["bemerkungen", "zustand_rueckgabe"]),
    messages: only(options.messages as Record<string, string> | undefined, ["bemerkungen", "zustand_rueckgabe"]),
  });
  const skateboards = useStepForm('skateboards', {
    fields: [],
    steps: only(steps, []) as Record<string, number>,
    initial: only(options.initial as FormValues | undefined, []),
    messages: only(options.messages as Record<string, string> | undefined, []),
  });
  const forms: RueckgabeErfassenForms = { verleihvorgaenge, skateboards };
  // the editor of a list is not a record of its own: the review and the success
  // page read the entries (PlanStep.review), never the half-filled editor
  const formList: StepForm[] = [verleihvorgaenge, skateboards];
  // The owner's rules after the build (intent-policies.json): a fixed value
  // for a field this flow sets itself, a narrower or wider pick — read at
  // render time, so a change works on the running application.
  usePolicyVersion();
  // a pick that belongs to another pick's record (A9): server filter + its client twin
  const dependsOn = (dep: unknown, field: string) => (typeof dep === 'string' && /^[a-f0-9]{24}$/i.test(dep) ? refFilter(field, dep) : undefined);
  const dependsWhere = (r: JourneyRecord, field: string, dep: unknown) => typeof dep !== 'string' || dep === '' || fieldRef(r, field) === dep;
  const searches = {
    verleihvorgaenge: useRecordSearch(servicePort, 'verleihvorgaenge', withPickPolicy('verleihvorgaenge', {
      searchFields: ["bemerkungen"] as never,
      // only the verleihvorgaenge of the skateboards picked before
      filter: combineFilters("r.v_status == 'verliehen' or r.v_status == 'ueberfaellig'", dependsOn(skateboardsTargetId, 'skateboard')),
      where: (r: JourneyRecord) => ((fieldLookup(r, "status")?.key ?? null) === "verliehen" || (fieldLookup(r, "status")?.key ?? null) === "ueberfaellig") && dependsWhere(r, 'skateboard', skateboardsTargetId) && (options.where?.verleihvorgaenge?.(r) ?? true),
      toItem: options.items?.verleihvorgaenge as never,
      includeTaken: true,
    })),
    skateboards: useRecordSearch(servicePort, 'skateboards', withPickPolicy('skateboards', {
      searchFields: ["bezeichnung"] as never,
      where: options.where?.skateboards,
      toItem: options.items?.skateboards as never,
      includeTaken: true,
    })),
  };
  // Whether a pick offers „Neu anlegen“ is the plan's call: off for the record
  // this flow changes, for multi picks, for a catalogue entity and for an
  // entity with its own flow. The page spreads `.select` and writes no `create=`.
  // what the person sees under the search field: the rule that narrows the
  // pick (the owner's, else the plan's) — and the link that changes it
  const hintFor = (key: string, entity: EntityKey, planned: PickWhere | null) => pickHint(key, planned,
    w => whereSentence(w, f => labelOf(entity, f), (f, v) => optionsOf(entity, f).find(o => o.key === String(v))?.label ?? String(v)),
    `#/verwaltung/anwendung?line=intent:rueckgabe-erfassen:read:${entity}`);
  // a fixed value the flow sets itself, as a review row with the link that changes it
  const setting = (entity: EntityKey, field: string, value: unknown): SummaryItem => ({
    key: `setting:${entity}.${field}`, label: labelOf(entity, field),
    value: optionsOf(entity, field).find(o => o.key === String(value))?.label ?? String(value ?? ''),
    href: `#/verwaltung/anwendung?line=intent:rueckgabe-erfassen:write:${entity}.${field}`,
  });
  const picks = {
    verleihvorgaenge: { ...searches.verleihvorgaenge, select: { ...searches.verleihvorgaenge.select, create: false as boolean, hint: hintFor('verleihvorgaenge', 'verleihvorgaenge', {"conditions": [{"field": "status", "op": "eq", "value": "verliehen"}, {"field": "status", "op": "eq", "value": "ueberfaellig"}], "mode": "any"} as PickWhere | null) } },
    skateboards: { ...searches.skateboards, select: { ...searches.skateboards.select, create: false as boolean, hint: hintFor('skateboards', 'skateboards', null as PickWhere | null) } },
  };

  const plan: PlanStep[] = [
    {
      key: 'verleihvorgaenge', entity: 'verleihvorgaenge', form: verleihvorgaenge, label: nounOne('verleihvorgaenge', entityLabel('verleihvorgaenge')),
      updates: () => verleihvorgaengeTargetId ?? undefined,
      // the review names the record this step changes; "Ändern" leads back to its pick
      target: () => verleihvorgaengeTargetId
        ? { key: 'target:verleihvorgaenge', label: nounOne('verleihvorgaenge', entityLabel('verleihvorgaenge')), value: picks.verleihvorgaenge.labelOf(verleihvorgaengeTargetId) ?? verleihvorgaengeTargetId, step: steps.verleihvorgaenge }
        : undefined,
      values: (): FormValues => ({
        status: policyFixedValue('verleihvorgaenge', 'status') ?? "zurueckgegeben",
        tatsaechliche_rueckgabe: policyFixedValue('verleihvorgaenge', 'tatsaechliche_rueckgabe') ?? todayIso(),
      }),

      // the review shows what this step sets itself — changeable on „Deine Anwendung“, not here
      settings: () => [setting('verleihvorgaenge', 'status', policyFixedValue('verleihvorgaenge', 'status') ?? "zurueckgegeben")],
    },
    {
      key: 'skateboards', entity: 'skateboards', form: skateboards, label: nounOne('skateboards', entityLabel('skateboards')), primary: true,
      updates: () => skateboardsTargetId ?? undefined,
      // the review names the record this step changes; "Ändern" leads back to its pick
      target: () => skateboardsTargetId
        ? { key: 'target:skateboards', label: nounOne('skateboards', entityLabel('skateboards')), value: picks.skateboards.labelOf(skateboardsTargetId) ?? skateboardsTargetId, step: steps.skateboards }
        : undefined,
      values: (): FormValues => ({
        verfuegbar: policyFixedValue('skateboards', 'verfuegbar') ?? true,
      }),

      // the review shows what this step sets itself — changeable on „Deine Anwendung“, not here
      settings: () => [setting('skateboards', 'verfuegbar', policyFixedValue('skateboards', 'verfuegbar') ?? true)],
    },
  ];

  const submit = useJourneySubmit(servicePort, plan, { draftKey: 'rueckgabe-erfassen', ...(options.check ? { check: options.check } : {}), onSuccess: (r) => {
    // EF-51: a created or changed parent record keeps its pair of doors in step (made, closed, reopened)
    for (const [k, rec] of Object.entries(r.records)) {
      const ent = plan.find(s => s.key === k)?.entity;
      if (ent && Object.values(DOOR_PARENTS).some(d => d.entity === ent)) void syncDoorsAfterWrite(ent, rec.id, rec.fields);
    }
  } });

  // A typed field the plan prefills from the picked record (`user:from_pick`),
  // still the person's to change: filled once, only while empty (PV-12)
  const prefillFrom = (pickKey: string, rec: JourneyRecord) => {
    void pickKey; void rec;
  };

  // Opened with `?<field>=<value>` for a field this flow asks — a dashboard
  // link that pre-picks the event, a form that hands the question on (J-2):
  // a typed field takes the value while it is empty (a draft wins), a pick
  // loads the record, takes it into the pick and selects it WITH its name.
  // `initial` with a bare record id gets its name the same way.
  const [linkedParams] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] ?? ''));
  useEffect(() => {
    let on = true;
    const coerce = (form: StepForm, key: string, raw: string): unknown => {
      const kind = form.rules[key]?.kind;
      if (kind === 'number') { const n = Number(raw); return Number.isFinite(n) ? n : raw; }
      if (kind === 'bool') return raw === 'true' || raw === '1' || raw === 'ja';
      return raw;
    };
    { const v = linkedParams.get('bemerkungen'); if (v !== null && isEmptyValue(verleihvorgaenge.get('bemerkungen'))) (verleihvorgaenge.set as (k: string, v: unknown) => void)('bemerkungen', coerce(verleihvorgaenge, 'bemerkungen', v)); }
    { const v = linkedParams.get('zustand_rueckgabe'); if (v !== null && isEmptyValue(verleihvorgaenge.get('zustand_rueckgabe'))) (verleihvorgaenge.set as (k: string, v: unknown) => void)('zustand_rueckgabe', coerce(verleihvorgaenge, 'zustand_rueckgabe', v)); }
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, []);

  /** The record(s) this flow CHANGES: picked through {...flow.picks.<entity>.select} {...flow.pick('<entity>')};
   *  picking prefills the form with the record's current values, and the plan step updates that record. */
  const targets = {
    verleihvorgaenge: {
      selectedId: verleihvorgaengeTargetId,
      onSelect: (id: string) => {
        setVerleihvorgaengeTargetId(id);
        const rec = picks.verleihvorgaenge.recordOf(id);
        if (rec) verleihvorgaenge.reset({ bemerkungen: fieldText(rec, "bemerkungen"), zustand_rueckgabe: fieldLookup(rec, "zustand_rueckgabe")?.key, });
        // survives a reload: in the draft's side data, and as `?record=` in the address (J-8)
        writeJourneyExtra('rueckgabe-erfassen', 'target:verleihvorgaenge', id);
        mirrorRecordParam(id);
      },
      get record(): JourneyRecord | undefined { return verleihvorgaengeTargetId ? picks.verleihvorgaenge.recordOf(verleihvorgaengeTargetId) : undefined; },
    },
    skateboards: {
      selectedId: skateboardsTargetId,
      onSelect: (id: string) => {
        setSkateboardsTargetId(id);
        const rec = picks.skateboards.recordOf(id);
        if (rec) skateboards.reset({ });
        // survives a reload: in the draft's side data, and (J-8)
        writeJourneyExtra('rueckgabe-erfassen', 'target:skateboards', id);
      },
      get record(): JourneyRecord | undefined { return skateboardsTargetId ? picks.skateboards.recordOf(skateboardsTargetId) : undefined; },
    },
  };
  // Opened for one record — `#/intents/rueckgabe-erfassen?record=<id>`, the dashboard's
  // flowActionFor(): that record is the one to change. Loaded, taken into the
  // pick and selected — when this flow may change it at all (the pick's rule).
  // After a reload the pick comes back the same way: from the address, else
  // from the draft's side data (J-8).
  const [linkedId] = useState(() => new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('record')
    ?? readJourneyExtra<string>('rueckgabe-erfassen', 'target:verleihvorgaenge'));
  useEffect(() => {
    if (!linkedId) return;
    let on = true;
    void servicePort.get('verleihvorgaenge', linkedId).then(rec => {
      if (!on || !rec || !((r: JourneyRecord) => (fieldLookup(r, "status")?.key ?? null) === "verliehen" || (fieldLookup(r, "status")?.key ?? null) === "ueberfaellig")(rec)) return;
      reportReadFailure('rueckgabe-erfassen:linked', null);
      picks.verleihvorgaenge.adopt(rec);
      targets.verleihvorgaenge.onSelect(rec.id);
      // the link named the record — start after the steps that pick it, without the start screen
      const after = Math.max(...Object.keys(targets).map(k => steps[k] ?? 1)) + 1;
      if (new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('record') === linkedId) requestWizardStep(after);
    }).catch(() => { if (on) reportReadFailure('rueckgabe-erfassen:linked', 'verleihvorgaenge'); });
    return () => { on = false; reportReadFailure('rueckgabe-erfassen:linked', null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per link
  }, [linkedId]);
  /** Props for a single-record pick step: {...flow.picks.x.select} {...flow.pick('x')} */
  const pick = (field: RueckgabeErfassenFieldKey) => {
    if (field in targets) {
      const t = targets[field as keyof typeof targets];
      return { selectedId: t.selectedId, onSelect: t.onSelect };
    }
    const owner = formList.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined; recordOf?(id: string): JourneyRecord | undefined }>)[field];
    return {
      selectedId: (typeof owner.get(field) === 'string' ? (owner.get(field) as string) : null) || null,
      // `field as never` collapsed the conditional SetArgs<E, never> to never and
      // no argument was assignable any more (tsc, live 23.09.2026); widen `set`
      // itself instead — the label stays a required third argument.
      onSelect: (id: string) => {
        (owner.set as (k: string, v: unknown, l?: string) => void)(field, id, search?.labelOf(id));
        const rec = search?.recordOf?.(id);
        if (rec) prefillFrom(field, rec);
      },
    };
  };
  /** Props for a multi-record pick step: {...flow.picks.x.select} {...flow.pickMany('x')} */
  const pickMany = (field: RueckgabeErfassenFieldKey) => {
    const owner = formList.find(f => f.keys.includes(field)) ?? formList[0];
    const search = (picks as Record<string, { labelOf(id: string): string | undefined }>)[field];
    return owner.records(field, id => search?.labelOf(id));
  };
  /** Validate every field the wizard asks in step `n` — for StepNav.onNext. */
  const validateStep = (n: number): boolean =>
    formList.every(f => f.validate(f.keys.filter(k => steps[k] === n)))    && Object.entries(targets).every(([k, t]) => steps[k] !== n || !!t.selectedId);
  const reset = () => { submit.reset(); formList.forEach(f => f.reset()); setVerleihvorgaengeTargetId(null); writeJourneyExtra('rueckgabe-erfassen', 'target:verleihvorgaenge', null); setSkateboardsTargetId(null); writeJourneyExtra('rueckgabe-erfassen', 'target:skateboards', null); mirrorRecordParam(null); };

  return {
    slug: 'rueckgabe-erfassen' as const,
    draftKey: 'rueckgabe-erfassen' as const,    entity: 'skateboards' as const,
    form: skateboards,
    forms, formList, picks, submit, steps, targets,    reviewStep: RUECKGABEERFASSEN_REVIEW_STEP,
    pick, pickMany, validateStep, reset,    // the door the hook reads through — for what it does not own: availability
    // (useOccupancy(flow.port, …)), a count (useRecordCount(flow.port, …)). A page
    // importing servicePort next to the hook fails gate 3 (fewo 05.10.2026: the
    // gate taught useOccupancy(servicePort, …) and forbade servicePort at once)
    // READ ONLY (list, count, get): the hook's submit plan is the one way this flow
    // writes — `flow.port.create` / `.update` do not exist, in the type or at runtime.
    port: flowReadPort,
  };
}

export type RueckgabeErfassenFlow = ReturnType<typeof useRueckgabeErfassenFlow>;
