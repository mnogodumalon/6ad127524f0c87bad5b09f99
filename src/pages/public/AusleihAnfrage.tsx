import { useEffect, useMemo, useState } from 'react';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { PublicShell } from '@/components/PublicShell';
import {
  loadPublicPagesConfig, PageUnavailableError,
  type PublicPagesConfig, type PublicPageConfig,
} from '@/lib/publicClient';
import {
  useStepForm, useJourneySubmit, useRecordSearch, useOccupancy,
  fieldLookup, fieldNumber, fieldText, formatFieldValue, formatRange,
  type SummaryItem,
} from '@/lib/journey';
import { createPublicPort } from '@/lib/journey/publicPort';
import { IntentWizardShell } from '@/components/blocks/IntentWizardShell';
import { EntitySelectStep } from '@/components/blocks/EntitySelectStep';
import { AvailabilityRangePicker } from '@/components/blocks/AvailabilityRangePicker';
import { Bound } from '@/components/blocks/Bound';
import { StepNav } from '@/components/blocks/StepNav';
import { SummaryStep } from '@/components/blocks/SummaryStep';
import { SuccessStep } from '@/components/blocks/SuccessStep';
import { tx } from '@/i18n';

const SLUG = 'ausleih-anfrage';
const DRAFT_KEY = 'ausleih-anfrage';

export default function AusleihAnfrage() {
  const [cfg, setCfg] = useState<PublicPagesConfig | null>(null);
  const [page, setPage] = useState<PublicPageConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    loadPublicPagesConfig(SLUG)
      .then(c => {
        setCfg(c);
        setPage(c?.pages[SLUG] ?? null);
        setLoading(false);
      })
      .catch(e => {
        if (e instanceof PageUnavailableError) setUnavailable(true);
        setLoading(false);
      });
  }, []);

  if (loading || unavailable || !cfg || !page) {
    return <PublicShell loading={loading} unavailable={!loading} />;
  }
  return <Request cfg={cfg} page={page} />;
}

function Request({ cfg, page }: { cfg: PublicPagesConfig; page: PublicPageConfig }) {
  const port = useMemo(() => createPublicPort(cfg, page), [cfg, page]);
  const [step, setStep] = useState(1);

  const kunde = useStepForm('kunden', {
    fields: ['kunde_firstname', 'kunde_lastname', 'email', 'telefon', 'schutzausruestung'],
    required: { kunde_firstname: true, kunde_lastname: true },
    steps: { kunde_firstname: 3, kunde_lastname: 3, email: 3, telefon: 3, schutzausruestung: 3 },
    autoComplete: true,
  });
  const verleih = useStepForm('verleihvorgaenge', {
    fields: ['kunde', 'skateboard', 'ausleihdatum', 'geplante_rueckgabe', 'bemerkungen'],
    required: { kunde: false, skateboard: true, ausleihdatum: true, geplante_rueckgabe: true },
    steps: { skateboard: 1, ausleihdatum: 2, geplante_rueckgabe: 2, bemerkungen: 3 },
    autoComplete: true,
  });

  const boards = useRecordSearch(port, 'skateboards', {
    searchFields: ['bezeichnung', 'marke'],
    toItem: r => {
      const typ = fieldLookup(r, 'typ')?.label;
      const zustand = fieldLookup(r, 'zustand')?.label;
      const preis = fieldNumber(r, 'preis_pro_tag');
      const foto = fieldText(r, 'foto');
      return {
        id: r.id,
        title: fieldText(r, 'bezeichnung'),
        subtitle: [fieldText(r, 'marke'), typ, zustand, preis != null ? `${formatFieldValue('skateboards', 'preis_pro_tag', preis)} / ${tx('Tag')}` : '']
          .filter(Boolean).join(' · '),
        icon: foto ? <img src={foto} alt="" className="h-12 w-12 rounded-lg object-cover" loading="lazy" /> : undefined,
      };
    },
  });

  const boardId = (verleih.get('skateboard') as string | null) ?? null;
  const board = boardId ? boards.recordOf(boardId) : undefined;
  const occupancy = useOccupancy(port, 'verleihvorgaenge', { resource: boardId });

  const submit = useJourneySubmit(port, [
    { key: 'kunde', entity: 'kunden', form: kunde },
    { key: 'verleih', entity: 'verleihvorgaenge', form: verleih, primary: true, needs: ['kunde'], link: { kunde: 'kunde' } },
  ], { draftKey: DRAFT_KEY });

  const from = verleih.get('ausleihdatum') as string | null;
  const to = verleih.get('geplante_rueckgabe') as string | null;
  const pricePerDay = board ? fieldNumber(board, 'preis_pro_tag') : null;
  const days = from && to ? Math.max(1, differenceInCalendarDays(parseISO(to), parseISO(from))) : null;

  const extraItems: SummaryItem[] = [];
  if (pricePerDay != null && days != null) {
    extraItems.push({
      key: 'schaetzung',
      label: tx('Geschätzter Preis (unverbindlich)'),
      value: `${formatFieldValue('skateboards', 'preis_pro_tag', pricePerDay * days)} (${days} × ${formatFieldValue('skateboards', 'preis_pro_tag', pricePerDay)})`,
    });
  }

  const restart = () => {
    submit.reset();
    kunde.reset();
    verleih.reset();
    setStep(1);
  };

  if (submit.result) {
    return (
      <PublicShell title={tx('Skateboard ausleihen')}>
        <SuccessStep
          result={submit.result}
          forms={[verleih, kunde]}
          title={tx('Anfrage gesendet')}
          whatHappensNext={tx('Wir prüfen deine Anfrage und melden uns bei dir. Kaution und Gesamtpreis legt unser Team danach fest.')}
          next={[{ label: tx('Weitere Anfrage'), onClick: restart }]}
        />
      </PublicShell>
    );
  }

  const steps = [
    { label: tx('Skateboard'), heading: tx('Welches Skateboard möchtest du?'), description: tx('Hier siehst du alle Boards, die aktuell verfügbar sind.') },
    { label: tx('Zeitraum'), heading: tx('Wann brauchst du das Board?'), description: tx('Belegte Tage sind durchgestrichen und nicht wählbar.') },
    { label: tx('Deine Daten'), heading: tx('Wie erreichen wir dich?') },
    { label: tx('Prüfen'), heading: tx('Alles richtig?') },
  ];

  return (
    <PublicShell title={tx('Skateboard ausleihen')} description={tx('Frage unverbindlich ein Skateboard für deinen Wunschzeitraum an.')}>
      <IntentWizardShell
        steps={steps}
        currentStep={step}
        onStepChange={setStep}
        back={false}
        forms={[verleih, kunde]}
        draftKey={DRAFT_KEY}
      >
        {step === 1 && (
          <>
            <EntitySelectStep
              {...boards.select}
              selectedId={boardId}
              avatar="none"
              searchPlaceholder={tx('Nach Name oder Marke suchen')}
              onSelect={id => {
                if (id !== boardId) {
                  verleih.set('skateboard', id, boards.labelOf(id));
                  verleih.set('ausleihdatum', null);
                  verleih.set('geplante_rueckgabe', null);
                }
              }}
            />
            <StepNav hideBack onNext={() => verleih.validate(['skateboard'])} nextStepLabel={tx('Zeitraum')} />
          </>
        )}
        {step === 2 && (
          <>
            {board && (
              <p className="mb-3 text-sm text-muted-foreground">
                {fieldText(board, 'bezeichnung')}
                {pricePerDay != null && ` · ${formatFieldValue('skateboards', 'preis_pro_tag', pricePerDay)} / ${tx('Tag')}`}
              </p>
            )}
            {occupancy.loading ? (
              <p className="text-sm text-muted-foreground">{tx('Belegung wird geladen …')}</p>
            ) : (
              <AvailabilityRangePicker
                {...verleih.range('ausleihdatum', 'geplante_rueckgabe', { blocked: occupancy.blocked, minNights: 1, unit: 'days' })}
              />
            )}
            {days != null && pricePerDay != null && (
              <p className="mt-3 text-sm text-muted-foreground">
                {tx`${days} Tage — geschätzt ${formatFieldValue('skateboards', 'preis_pro_tag', pricePerDay * days)} (unverbindlich)`}
              </p>
            )}
            <StepNav
              onBack={() => setStep(1)}
              onNext={() => !occupancy.loading && verleih.validate(['ausleihdatum', 'geplante_rueckgabe'])}
              nextStepLabel={tx('Deine Daten')}
            />
          </>
        )}
        {step === 3 && (
          <>
            <div className="space-y-4">
              <Bound form={kunde} name="kunde_firstname" />
              <Bound form={kunde} name="kunde_lastname" />
              <Bound form={kunde} name="email" />
              <Bound form={kunde} name="telefon" />
              <Bound form={kunde} name="schutzausruestung" />
              <Bound form={verleih} name="bemerkungen" label={tx('Nachricht an uns')} hint={tx('Optional')} />
            </div>
            <StepNav
              onBack={() => setStep(2)}
              onNext={() => {
                const a = kunde.validate();
                const b = verleih.validate(['bemerkungen']);
                return a && b;
              }}
              nextStepLabel={tx('Prüfen')}
            />
          </>
        )}
        {step === 4 && (
          <>
            {from && to && (
              <p className="mb-3 text-sm text-muted-foreground">{formatRange(from, to, 'days')}</p>
            )}
            <SummaryStep
              forms={[verleih, kunde]}
              submit={submit}
              items={extraItems}
              confirmLabel={tx('Anfrage absenden')}
              whatHappensNext={tx('Deine Anfrage wird als Reservierung vorgemerkt. Wir melden uns, sobald unser Team sie bestätigt hat.')}
            />
          </>
        )}
      </IntentWizardShell>
    </PublicShell>
  );
}
