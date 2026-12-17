import { llegirSerie, tram, caigudaMaxima, mesos, pct, mesAny, setmanal } from '../lib/series.mjs';
import { grafic } from '../lib/render.mjs';

// Sèrie "Quant va caure?": dades oficials diàries d'un ETF que replica l'MSCI World, en euros.
export default function peca() {
  const tot = llegirSerie(new URL('../dades/msci-world-eur.csv', import.meta.url));
  const covid = caigudaMaxima(tram(tot, '2020-01-01', '2020-12-31'));
  const recup = tot.find((p) => p.d > covid.fons.d && p.v >= covid.pic.v);
  const diari = tram(tot, '2019-07-01', '2021-06-30');
  // setmanal, però conservant el dia exacte del mínim perquè el punt quedi sobre la línia
  const finestra = setmanal(diari).filter((p) => +p.d !== +covid.fons.d).concat([covid.fons]).sort((a, b) => a.d - b.d);
  const episodis = [['2011', '2011-01-01', '2012-12-31'], ['2015-16', '2015-01-01', '2016-12-31'], ['2018', '2018-01-01', '2019-12-31'],
    ['2020', '2020-01-01', '2020-12-31'], ['2022', '2022-01-01', '2023-12-31'], ['2025', '2025-01-01', '2025-12-31']]
    .map(([nom, a, b]) => {
      const c = caigudaMaxima(tram(tot, a, b));
      const r = tot.find((p) => p.d > c.fons.d && p.v >= c.pic.v);
      return [nom, pct(c.pct), r ? `${mesos(c.fons.d, r.d)} mesos` : 'encara no'];
    });
  return {
    serie: 'Quant va caure?',
    diapositives: [
      { tipus: 'portada', titol: 'La covid: quant va caure la borsa mundial?', sub: 'I quant va trigar a recuperar-se. Dades reals, dia a dia.' },
      { tipus: 'xifra', abans: `Del ${covid.pic.d.getUTCDate()} de febrer al ${covid.fons.d.getUTCDate()} de març de 2020:`, xifra: pct(covid.pct), text: 'En **un mes**. Si tenies 10.000 €, en veies uns 6.600.', to: 'neg' },
      { tipus: 'grafic', titol: 'La caiguda i la recuperació', svg: grafic(finestra, {
        ombra: { des: covid.pic.d, fins: recup.d },
        etiquetes: [{ d: covid.fons.d, v: covid.fons.v, text: pct(covid.pct), color: '#c8453b', dreta: true },
          { d: recup.d, v: recup.v, text: 'Recuperat', color: '#2d6a4f', ancora: 'end' }] }),
        text: `Va tornar al nivell d'abans el **${mesAny(recup.d)}**: ${mesos(covid.fons.d, recup.d)} mesos després del mínim.` },
      { tipus: 'taula', titol: 'No va ser l\'única', capcalera: ['Any', 'Caiguda', 'Recuperació'], files: episodis,
        text: 'Caiguda màxima de cada episodi i temps des del mínim fins a recuperar el nivell anterior.' },
      { tipus: 'llista', titol: 'Què en podem aprendre', punts: [
        'Les caigudes del 20-30% **passen sovint**, no són una excepció.',
        'Qui va vendre al març de 2020 **va fer real la pèrdua**.',
        'El passat no garanteix que la propera es recuperi igual de ràpid.',
      ] },
      { tipus: 'tancament', titol: 'Invertir en borsa és acceptar caigudes com aquestes.', text: 'Si una caiguda del 34% et faria vendre, potser necessites menys risc.', fonts: 'valors liquidatius oficials diaris d\'un ETF de l\'MSCI World en euros, 2009-2026' },
    ],
    text: `Febrer-març de 2020: la borsa mundial va caure un ${pct(covid.pct)} en un mes.

Va trigar ${mesos(covid.fons.d, recup.d)} mesos a recuperar el nivell d'abans (${mesAny(recup.d)}). I no va ser l'única caiguda forta dels últims 15 anys.

Dades: valors liquidatius oficials diaris d'un ETF que replica l'índex MSCI World, en euros. El passat no garanteix el futur.

Contingut educatiu. No és una recomanació d'inversió.

#financesencatala #borsa #inversio #finances #quantvacaure`,
  };
}
