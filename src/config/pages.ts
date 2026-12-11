/**
 * pages — the plan's DESIGNED public pages as data: ONE spec per page (`orchestrator/pagespec.py`), generated
 * from plan + structure. Its parts are in the plural (sources with their role, creates, selections,
 * counters, previews, extras); `src/config/entries.ts` and `src/config/lists.ts` are VIEWS of it.
 */
import type { PageSpec } from '@/lib/journey/pageSpec';

/** slug → the page's spec. Empty when the plan has no designed page shape. */
export const PAGES: Record<string, PageSpec> = {
  "ausleih-anfrage": {
    "slug": "ausleih-anfrage",
    "shape": "entry",
    "frame": {
      "link": null
    },
    "sources": [
      {
        "role": "subject",
        "entity": "skateboards",
        "parentRef": null,
        "mode": "all",
        "conditions": [],
        "maxRecords": null,
        "title": "bezeichnung",
        "body": [
          "marke",
          "typ",
          "zustand",
          "preis_pro_tag"
        ],
        "scopedByDoor": false
      },
      {
        "role": "entries",
        "entity": "verleihvorgaenge",
        "columns": [
          "ausleihdatum",
          "geplante_rueckgabe",
          "status"
        ],
        "by": "shown",
        "ref": "skateboard"
      }
    ],
    "creates": [
      {
        "role": "parent",
        "entity": "kunden",
        "fields": [
          {
            "key": "email",
            "required": false
          },
          {
            "key": "telefon",
            "required": false
          },
          {
            "key": "kunde_lastname",
            "required": true
          },
          {
            "key": "kunde_firstname",
            "required": true
          },
          {
            "key": "schutzausruestung",
            "required": false
          }
        ],
        "systemFields": [],
        "deviceFields": [],
        "keyField": null,
        "ref": "kunde"
      },
      {
        "role": "main",
        "entity": "verleihvorgaenge",
        "fields": [
          {
            "key": "bemerkungen",
            "required": false
          },
          {
            "key": "ausleihdatum",
            "required": true
          },
          {
            "key": "geplante_rueckgabe",
            "required": true
          }
        ],
        "systemFields": [],
        "deviceFields": [],
        "keyField": null,
        "linkRef": null,
        "shownRef": "skateboard"
      }
    ],
    "selections": [
      {
        "kind": "one",
        "field": "skateboard",
        "source": "skateboards"
      }
    ],
    "counters": [],
    "previews": [],
    "extras": [],
    "reads": {
      "skateboards": [],
      "verleihvorgaenge": [
        "skateboard"
      ]
    },
    "choices": [
      {
        "id": "booking",
        "on": {
          "part": "main",
          "field": null
        },
        "source": {
          "kind": "period",
          "from": "ausleihdatum",
          "to": "geplante_rueckgabe",
          "unit": "night"
        },
        "taken": {
          "entity": "verleihvorgaenge",
          "per": "skateboard",
          "keys": [],
          "period": {
            "from": "ausleihdatum",
            "to": "geplante_rueckgabe"
          },
          "free": null,
          "skip": null
        },
        "max": {
          "each": 1,
          "stock": null,
          "perSend": null
        }
      }
    ]
  }
};
