import { capitalAmbComissio, eur, pct } from '../lib/series.mjs';
import { barres } from '../lib/render.mjs';

export default function peca() {
  const base = { aportacioMensual: 200, anys: 30, rendimentAnual: 0.06 };
  const barat = capitalAmbComissio({ ...base, comissioAnual: 0.002 });
  const car = capitalAmbComissio({ ...base, comissioAnual: 0.018 });
  const dif = barat.final - car.final;
  return {
    serie: 'Conceptes en 1 minut',
    diapositives: [
      { tipus: 'portada', titol: 'Un 1,8% de comissió sembla poc. No ho és.', sub: '200 € al mes durant 30 anys. Només canvia la comissió.' },
      { tipus: 'xifra', abans: 'Diferència al cap de 30 anys:', xifra: eur(dif), text: `És un **${pct(dif / barat.final)}** del que hauries tingut. Has aportat el mateix: ${eur(barat.aportat)}.`, to: 'neg' },
      { tipus: 'lliure', titol: 'Mateixos diners, mateix mercat', html: barres([
        { etiqueta: 'Comissió 0,2% anual', valor: barat.final, text: eur(barat.final), color: '#2d6a4f' },
        { etiqueta: 'Comissió 1,8% anual', valor: car.final, text: eur(car.final), color: '#c8453b' },
      ]), text: 'La comissió es cobra **cada any sobre tot el que tens**, no només sobre el que aportes.' },
      { tipus: 'llista', titol: 'On la trobes', punts: [
        'Al document de dades fonamentals del fons, com a **"despeses corrents"** (o TER).',
        'Els fons indexats solen estar per sota del 0,5%.',
        'Molts fons de gestió activa de banc superen l\'1,5%.',
      ] },
      { tipus: 'tancament', titol: 'Abans d\'invertir, mira la comissió anual.', text: 'Una comissió alta ha de justificar-se amb alguna cosa que la compensi.', fonts: 'càlcul propi (6% anual brut hipotètic, capitalització mensual)' },
    ],
    text: `200 € al mes durant 30 anys. Mateix mercat. L'única diferència és la comissió anual: 0,2% o 1,8%.

Resultat: ${eur(dif)} de diferència. Un ${pct(dif / barat.final)} del que hauries tingut.

La comissió es cobra cada any sobre tot el capital, i per això pesa tant amb el temps. La trobaràs al document de dades fonamentals com a "despeses corrents".

El 6% anual és un supòsit, no una previsió.

Contingut educatiu. No és una recomanació d'inversió.

#finances #financesencatala #fonsindexats #comissions #inversio`,
  };
}
