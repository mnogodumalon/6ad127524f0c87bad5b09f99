/**
 * useAusleihAnfragePage — the workings of the public page „ausleih-anfrage“, generated from the plan (custom-block spec, step 2).
 *
 * Skateboard ausleihen
 *
 * The page's surface draws what this returns and nothing else: it loads no config, makes no port, reads no
 * link, builds no form and sends nothing itself — the gate refuses a page that does.
 *
 *   const page = useAusleihAnfragePage();
 *   if (page.state === 'open') … page.forms.<entity> (bind fields with <Bound form={…} name="…" />),
 *   page.pick('<entity>', '<field>') (spread onto <ChoiceGroup>), page.send()
 *   if (page.state === 'sent') … page.sent.sent (the answers as sent), page.another()
 *
 * States: loading · unavailable (not published) · missing-link (opened without its record) · open · sent.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { fieldText, type JourneyPort } from '@/lib/journey';
import { sentStorageKey } from '@/lib/journey/draft';
import { newRecordKey, rememberSubmission } from '@/lib/journey/ownSubmissions';
import { foldCounts, foldSums, readSent, refuseIncomplete, writeSent, type EntrySent } from '@/lib/journey/publicSend';
import type { EntityKey } from '@/lib/journey/rules';
import { useJourneySubmit, type JourneySubmit, type PlanContext, type PlanStep } from '@/lib/journey/useJourneySubmit';
import { useLiveList, type LiveListState } from '@/lib/journey/useLiveList';
import { usePublicPage, type PublicPageBase } from '@/lib/journey/usePublicPage';
import { useStepForm, type RecordProps, type RecordsProps, type StepForm, type SummaryItem } from '@/lib/journey/useStepForm';
import { evalComputed, type Computed } from '@/config/form-enhancements/types';

export const AusleihAnfrageSlug = 'ausleih-anfrage';

export type AusleihAnfrageState = 'loading' | 'unavailable' | 'missing-link' | 'open' | 'sent';
export type AusleihAnfrageListKey = 'skateboards' | 'verleihvorgaenge';
export type AusleihAnfrageFormKey = 'kunden' | 'verleihvorgaenge';

/** One choice of a record of a list the page shows — spread onto <ChoiceGroup>. */
export interface AusleihAnfragePick extends RecordProps {
  options: Array<{ key: string; label: string }>;
  required: boolean;
}

/** Several records of a list the page shows — spread onto <ChoiceChecks>. */
export interface AusleihAnfrageSeveral extends RecordsProps {
  options: Array<{ key: string; label: string }>;
}

/** The entries of a record the page takes several times in one send (the editor, what was added). */
export interface AusleihAnfrageItems {
  form: StepForm;
  entries: Array<{ id: string; rows: SummaryItem[] }>;
  /** takes the editor's values as one more entry — false when a required field is missing */
  add(): boolean;
  remove(id: string): void;
}

export interface AusleihAnfrageOptions {
  /** fresh reads before every send (the page's own checks): the sentence that refuses, or null */
  check?: (ctx: PlanContext) => Promise<string | null | undefined> | string | null | undefined;
}

export interface AusleihAnfragePage {
  state: AusleihAnfrageState;
  base: PublicPageBase;
  /** the owner's words for the page (Seitenverwaltung) */
  title: string;
  description: string;
  /** the record the link names, null for a page without one */
  linkedId: string | null;
  /** the lists the page shows (read through the page's door, refreshed) */
  lists: Record< AusleihAnfrageListKey, LiveListState>;
  /** one form per record the page takes once per send — bind its fields */
  forms: Record< AusleihAnfrageFormKey, StepForm>;
  /** a field the visitor picks from a list the page shows; null for any other field */
  pick(form: AusleihAnfrageFormKey, key: string): AusleihAnfragePick | null;
  /** a field that takes several records of a list the page shows; null for any other field */
  several(form: AusleihAnfrageFormKey, key: string): AusleihAnfrageSeveral | null;
  /** the record the page takes several times in one send, null when it takes none */
  items: AusleihAnfrageItems | null;
  /** values the page computes and sends along (never asked), per field */
  computed: Record<string, number | null>;
  /** checks every form and sends — false when something is missing (the errors stand at their fields) */
  send(): Promise<boolean>;
  submit: JourneySubmit;
  /** what this device sent here (kept across reloads), null before */
  sent: EntrySent | null;
  another(): void;
}

interface Item { id: string; values: Record<string, unknown>; rows: SummaryItem[] }
interface FormSpec {
  key: string; entity: string; multiple: boolean;
  fields: Array<{ key: string; required: boolean }>;
  picks: Array<{ key: string; entity: string; title: string | null; required: boolean }>;
  several: Array<{ key: string; entity: string; title: string | null; required: boolean }>;
  links: Record<string, string>; keyField: string | null; deviceFields: string[]; linkRef: string | null;
  derived: Array<{ field: string; tree: unknown }>;
}

/** the records the page creates, in the order of the send (a record another one links to comes first) */
const FORMS: FormSpec[] = [{"key": "kunden", "entity": "kunden", "multiple": false, "fields": [{"key": "email", "required": false}, {"key": "telefon", "required": false}, {"key": "kunde_lastname", "required": true}, {"key": "kunde_firstname", "required": true}, {"key": "schutzausruestung", "required": false}], "picks": [], "several": [], "links": {}, "keyField": null, "deviceFields": [], "linkRef": null, "derived": []}, {"key": "verleihvorgaenge", "entity": "verleihvorgaenge", "multiple": false, "fields": [{"key": "bemerkungen", "required": false}, {"key": "ausleihdatum", "required": true}, {"key": "geplante_rueckgabe", "required": true}], "picks": [{"key": "skateboard", "entity": "skateboards", "title": "bezeichnung", "required": true}], "several": [], "links": {"kunde": "kunden"}, "keyField": null, "deviceFields": [], "linkRef": null, "derived": []}];
const spec = (key: string): FormSpec | undefined => FORMS.find(f => f.key === key);
const keysOf = (f: FormSpec | undefined): string[] => (f ? [...f.fields, ...f.picks, ...f.several].map(x => x.key) : []);
const requiredOf = (f: FormSpec | undefined): Record<string, boolean> =>
  Object.fromEntries((f ? [...f.fields, ...f.picks, ...f.several] : []).map(x => [x.key, x.required]));

export function useAusleihAnfragePage(options: AusleihAnfrageOptions = {}): AusleihAnfragePage {
  const base = usePublicPage(AusleihAnfrageSlug);
  const port = base.port;
  const visitor = '';
  const list0 = useLiveList(port, 'skateboards' as EntityKey, { enabled: Boolean(port) });
  const list1 = useLiveList(port, 'verleihvorgaenge' as EntityKey, { enabled: Boolean(port) });
  const lists = { 'skateboards': list0, 'verleihvorgaenge': list1, } as Record< AusleihAnfrageListKey, LiveListState>;
  const form0 = useStepForm('kunden' as EntityKey, { fields: keysOf(spec('kunden')), required: requiredOf(spec('kunden')), autoComplete: true });
  const form1 = useStepForm('verleihvorgaenge' as EntityKey, { fields: keysOf(spec('verleihvorgaenge')), required: requiredOf(spec('verleihvorgaenge')), autoComplete: true });
  const items: Item[] = [];
  const setItems = (_: Item[]) => undefined;
  const itemsRef = useRef<Item[]>(items);
  itemsRef.current = items;
  const formOf: Record<string, StepForm> = { 'kunden': form0 as unknown as StepForm, 'verleihvorgaenge': form1 as unknown as StepForm, };
  const keyRef = useRef<string>(newRecordKey());
  const storeKey = useMemo(() => sentStorageKey('page', 'ausleih-anfrage', base.linkedId), [base.linkedId]);
  const [sent, setSent] = useState<EntrySent | null>(() => readSent(storeKey));
  useEffect(() => { setSent(readSent(storeKey)); }, [storeKey]);

  const recordsOf = (entity: string) => (lists as Record<string, LiveListState | undefined>)[entity]?.records ?? [];
  const optionsOf = (entity: string, title: string | null) =>
    recordsOf(entity).map(r => ({ key: r.id, label: (title ? fieldText(r, title) : '') || '—' }));

  /** the values the page computes from what this send carries (declared derivations) */
  const computeFor = (f: FormSpec, values: Record<string, unknown>, rows: Array<Record<string, unknown>>) =>
    Object.fromEntries(f.derived.map(d => {
      const tree = foldSums(foldCounts(d.tree, rows), inner => rows.reduce((sum, r) => sum + (evalComputed(inner as Computed, r, { lookupLists: {} }) ?? 0), 0));
      return [d.field, evalComputed(tree as Computed, values, { lookupLists: {} })];
    }));
  const extrasOf = (f: FormSpec): Record<string, unknown> => ({
    ...(f.keyField ? { [f.keyField]: keyRef.current } : {}),
    ...Object.fromEntries(f.deviceFields.map(k => [k, visitor])),
    ...(f.linkRef && base.linkedId ? { [f.linkRef]: base.linkedId } : {}),
  });

  const plan: PlanStep[] = useMemo(() => FORMS.flatMap((f): PlanStep[] => {
    const link = Object.fromEntries(Object.entries(f.links));
    if (!f.multiple) {
      return [{
        key: f.key, entity: f.entity as EntityKey, form: formOf[f.key], primary: f.key === "kunden",
        values: () => ({ ...extrasOf(f), ...computeFor(f, formOf[f.key].payload() as Record<string, unknown>, itemsRef.current.map(it => it.values)) }),
        ...(Object.keys(link).length ? { link } : {}),
      }];
    }
    return itemsRef.current.map(it => ({
      key: `${f.key}-${it.id}`, entity: f.entity as EntityKey,
      values: () => ({ ...it.values, ...extrasOf(f) }),
      ...(Object.keys(link).length ? { link } : {}),
      review: () => it.rows,
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [items, base.linkedId, visitor]);

  const submit = useJourneySubmit(port as JourneyPort, plan, {
    draftKey: `ausleih-anfrage:${base.linkedId ?? ''}`,
    ...(options.check ? { check: (ctx: PlanContext) => refuseIncomplete(async () => (await options.check!(ctx)) ?? null)() } : {}),
  });

  const many = FORMS.find(f => f.multiple) ?? null;
  const addItem = (): boolean => {
    if (!many) return false;
    const form = formOf[many.key];
    if (!form.validate()) return false;
    const item: Item = { id: newRecordKey(), values: form.payload() as Record<string, unknown>, rows: form.summary() };
    itemsRef.current = [...itemsRef.current, item];
    setItems(itemsRef.current);
    form.reset();
    return true;
  };
  const [sendSoon, setSendSoon] = useState(false);
  const finish = (result: Awaited<ReturnType<JourneySubmit['run']>>) => {
    if (!result) return false;
    for (const f of FORMS) {
      const ids = Object.entries(result.records).filter(([k]) => k === f.key || k.startsWith(`${f.key}-`)).map(([, r]) => r.id).filter(Boolean);
      if (f.keyField && ids.length) rememberSubmission(f.entity, ids, keyRef.current, { linkedId: base.linkedId ?? null });
    }
    const next: EntrySent = { subject: null, at: new Date().toISOString(),
      sent: [...FORMS.filter(f => !f.multiple).flatMap(f => formOf[f.key].summary()), ...itemsRef.current.flatMap(it => it.rows)] };
    writeSent(storeKey, next);
    setSent(next);
    return true;
  };
  useEffect(() => {
    if (!sendSoon) return;
    setSendSoon(false);
    void submit.run().then(finish);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendSoon]);
  const send = async (): Promise<boolean> => {
    if (submit.submitting) return false;
    let ok = true;
    for (const f of FORMS) if (!f.multiple) ok = formOf[f.key].validate() && ok;
    if (many) {
      const editor = formOf[many.key];
      const filled = keysOf(many).some(k => { const v = (editor.values as Record<string, unknown>)[k]; return v !== undefined && v !== null && v !== ''; });
      if (filled && !addItem()) ok = false;
      if (itemsRef.current.length === 0) ok = false;
    }
    if (!ok) return false;
    if (many) { setSendSoon(true); return true; }       // an entry added just now is in the plan after the next render
    return finish(await submit.run());
  };
  const another = () => {
    writeSent(storeKey, null);
    setSent(null);
    submit.reset();
    for (const f of FORMS) formOf[f.key].reset();
    itemsRef.current = [];
    setItems([]);
    keyRef.current = newRecordKey();
  };

  const pick = (form: AusleihAnfrageFormKey, key: string): AusleihAnfragePick | null => {
    const p = spec(form)?.picks.find(x => x.key === key);
    if (!p) return null;
    const of = formOf[form];
    const options = optionsOf(p.entity, p.title);
    const rec = of.record(key);
    return { ...rec, options, required: p.required, onChange: id => {
      rec.onChange(id);
      if (id) (of.set as unknown as (k: string, v: unknown, label?: string) => void)(key, id, options.find(o => o.key === id)?.label);
    } };
  };
  const several = (form: AusleihAnfrageFormKey, key: string): AusleihAnfrageSeveral | null => {
    const p = spec(form)?.several.find(x => x.key === key);
    if (!p) return null;
    const options = optionsOf(p.entity, p.title);
    return { ...formOf[form].records(key, id => options.find(o => o.key === id)?.label), options };
  };
  const main = FORMS.find(f => !f.multiple);
  const computed = main ? computeFor(main, formOf[main.key].values as Record<string, unknown>, items.map(it => it.values)) : {};

  const state: AusleihAnfrageState = base.status !== 'ready' ? base.status : sent ? 'sent' : 'open';
  return {
    state, base, title: base.title, description: base.description, linkedId: base.linkedId,
    lists, forms: formOf as Record< AusleihAnfrageFormKey, StepForm>, pick, several,
    items: many ? { form: formOf[many.key], entries: items.map(it => ({ id: it.id, rows: it.rows })), add: addItem,
                    remove: (id: string) => { itemsRef.current = itemsRef.current.filter(it => it.id !== id); setItems(itemsRef.current); } } : null,
    computed: computed as Record<string, number | null>, send, submit, sent, another,
  };
}
