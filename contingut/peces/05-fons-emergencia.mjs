import { eur } from '../lib/series.mjs';

export default function peca() {
  const despeses = 1400;
  return {
    serie: 'Abans d\'invertir',
    diapositives: [
      { tipus: 'portada', titol: 'Abans d\'invertir un euro: el fons d\'emergència.', sub: 'El pas que gairebé tothom se salta.' },
      { tipus: 'text', titol: 'Què és', text: 'Uns diners **apartats i disponibles** per si perds la feina, s\'espatlla el cotxe o tens una despesa imprevista.' },
      { tipus: 'xifra', abans: 'Referència habitual: de 3 a 6 mesos de despeses.', xifra: `${eur(despeses * 3)}`, text: `Si gastes ${eur(despeses)} al mes, el mínim seria aquest. L'ideal, **${eur(despeses * 6)}**.` },
      { tipus: 'llista', titol: 'On tenir-lo', punts: [
        'En un lloc **sense risc i que puguis treure de seguida** (compte remunerat o similar).',
        '**No en borsa**: les emergències solen arribar quan el mercat també va malament.',
        'Separat del compte del dia a dia, perquè no se\'n vagi sense adonar-te\'n.',
      ] },
      { tipus: 'tancament', titol: 'Primer el coixí. Després, invertir.', text: 'Així no hauràs de vendre en el pitjor moment.', fonts: 'criteri habitual d\'educació financera (3-6 mesos de despeses)' },
    ],
    text: `Abans d'invertir, el fons d'emergència: de 3 a 6 mesos de despeses en un lloc sense risc i disponible.

Si gastes ${eur(despeses)} al mes, parlem d'entre ${eur(despeses * 3)} i ${eur(despeses * 6)}.

Per què primer? Perquè les emergències solen arribar quan la borsa també va malament, i no vols haver de vendre en el pitjor moment.

Contingut educatiu. No és una recomanació d'inversió.

#financesencatala #estalvi #fonsdemergencia #finances #inversio`,
  };
}
