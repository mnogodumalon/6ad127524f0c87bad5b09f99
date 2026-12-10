/**
 * Required-field messages — WRITTEN BY THE BUILD AGENT, never by a heuristic.
 *
 * The layer knows two things about an empty required field: that it is
 * required and what its label is. Out of that it can only say „„Anreise" ist
 * ein Pflichtfeld". What the person should do instead („Bitte einen Gast
 * auswählen.") is meaning, and meaning is the agent's: the Phase-2 orchestrator
 * writes one short instruction per required field — what is needed, not why — to
 * `.intents-staging/messages.json`, the integration step validates it against
 * the app metadata and renders it into the block below. Scaffold updates keep
 * the block. Do not edit outside the markers.
 *
 * Every door reads this and nothing else: `useStepForm` (flows and public
 * pages), the generated {Entity}Dialog and the public form's server-error line.
 * A field without a sentence falls back to the label sentence — never to a
 * bare „Dieses Feld ist erforderlich".
 *
 * Required fields per entity (from the base view):
 *   - skateboards: bezeichnung (Bezeichnung), typ (Typ), zustand (Zustand), preis_pro_tag (Preis pro Tag (in €))
 *   - kunden: kunde_firstname (Vorname), kunde_lastname (Nachname)
 *   - verleihvorgaenge: kunde (Kunde), skateboard (Skateboard), ausleihdatum (Ausleihdatum), geplante_rueckgabe (Geplantes Rückgabedatum), status (Status)
 *   - skateparks: parkname (Name des Skateparks)
 */
import { t, tx } from '@/i18n';
import { labelOf, type EntityKey } from './rules';

/** The writable fields of each entity — the keys a message may address (generated). */
export interface MessageFields {
  "skateboards": "bezeichnung" | "marke" | "typ" | "deckbreite" | "zustand" | "preis_pro_tag" | "verfuegbar" | "foto" | "bemerkungen";
  "kunden": "kunde_firstname" | "kunde_lastname" | "geburtsdatum" | "email" | "telefon" | "instagram_profil" | "strasse" | "hausnummer" | "plz" | "ort" | "schutzausruestung";
  "verleihvorgaenge": "kunde" | "skateboard" | "ausleihdatum" | "geplante_rueckgabe" | "tatsaechliche_rueckgabe" | "kaution" | "gesamtpreis" | "status" | "zustand_rueckgabe" | "bemerkungen";
  "skateparks": "parkname" | "strasse" | "hausnummer" | "plz" | "ort" | "standort" | "oeffnungszeiten" | "ansprechperson" | "bemerkungen";
}
export type MessageFieldKey<E extends EntityKey> = E extends keyof MessageFields ? MessageFields[E] : never;

export const REQUIRED_MESSAGES: { [E in EntityKey]?: Partial<Record<MessageFieldKey<E>, string>> } = {
  // <custom:messages>
  skateboards: { bezeichnung: "Bitte die Bezeichnung des Boards eingeben.", typ: "Bitte den Typ des Boards wählen.", zustand: "Bitte den Zustand des Boards wählen.", preis_pro_tag: "Bitte den Preis pro Tag eingeben." },
  kunden: { kunde_firstname: "Bitte den Vornamen eingeben.", kunde_lastname: "Bitte den Nachnamen eingeben." },
  verleihvorgaenge: { kunde: "Bitte einen Kunden auswählen.", skateboard: "Bitte ein Skateboard auswählen.", ausleihdatum: "Bitte das Ausleihdatum wählen.", geplante_rueckgabe: "Bitte das geplante Rückgabedatum wählen.", status: "Bitte den Status wählen." },
  skateparks: { parkname: "Bitte den Namen des Skateparks eingeben." },
  // </custom:messages>
};

/** The sentence shown when `key` of `entity` is required and empty — the
 *  agent's own text (translated at runtime like every page string), else the
 *  label sentence. Call it while rendering, not at module scope. */
export function requiredMessage(entity: EntityKey, key: string): string {
  const own = (REQUIRED_MESSAGES as Record<string, Record<string, string | undefined> | undefined>)[entity]?.[key];
  if (own && own.trim()) return tx(own);
  return t('v_required', { label: labelOf(entity, key) });
}

/** True when the agent wrote a sentence for the field. */
export function hasOwnMessage(entity: EntityKey, key: string): boolean {
  const own = (REQUIRED_MESSAGES as Record<string, Record<string, string | undefined> | undefined>)[entity]?.[key];
  return Boolean(own && own.trim());
}
