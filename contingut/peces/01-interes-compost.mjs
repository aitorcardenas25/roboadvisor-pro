import { capitalAmbComissio, eur } from '../lib/series.mjs';
import { barres } from '../lib/render.mjs';

export default function peca() {
  const R = 0.05, M = 150; // escenari hipotètic, no és una previsió
  const als25 = capitalAmbComissio({ aportacioMensual: M, anys: 40, rendimentAnual: R, comissioAnual: 0 });
  const als35 = capitalAmbComissio({ aportacioMensual: M, anys: 30, rendimentAnual: R, comissioAnual: 0 });
  return {
    serie: 'Conceptes en 1 minut',
    diapositives: [
      { tipus: 'portada', titol: 'Començar als 25 o als 35: quina diferència fa?', sub: 'Mateixos 150 € al mes. Deu anys de diferència.' },
      { tipus: 'xifra', abans: 'Si comences als 25 i t\'hi estàs fins als 65:', xifra: eur(als25.final), text: `Has posat **${eur(als25.aportat)}**. La resta l'han fet els interessos.`, to: 'pos' },
      { tipus: 'xifra', abans: 'Si comences als 35:', xifra: eur(als35.final), text: `Has posat **${eur(als35.aportat)}**. Només ${eur(als25.aportat - als35.aportat)} menys, però acabes amb ${eur(als25.final - als35.final)} menys.` },
      { tipus: 'lliure', titol: 'Per què passa?', html: barres([
        { etiqueta: 'Comença als 25', valor: als25.final, text: eur(als25.final), color: '#2d6a4f' },
        { etiqueta: 'Comença als 35', valor: als35.final, text: eur(als35.final), color: '#0d1f1a' },
      ]), text: '**Interès compost:** els guanys d\'un any també generen guanys els anys següents. Com més temps, més pes té.' },
      { tipus: 'llista', titol: 'El que NO diu aquest càlcul', punts: [
        'El 5% anual és un **supòsit** per entendre la idea, no una previsió.',
        'Hi haurà anys amb pèrdues. La borsa no puja en línia recta.',
        'No té en compte comissions, impostos ni inflació.',
      ] },
      { tipus: 'tancament', titol: 'La idea clau: el temps pesa més que la quantitat.', fonts: 'càlcul propi (aportació mensual, 5% anual hipotètic, capitalització mensual)' },
    ],
    text: `Començar als 25 o als 35 amb els mateixos 150 € al mes pot suposar ${eur(als25.final - als35.final)} de diferència als 65 anys.

No és màgia: és interès compost. Els guanys d'un any també generen guanys els anys següents.

Ull: el 5% anual és un supòsit per entendre la idea, no una previsió. Hi haurà anys dolents, comissions i impostos.

Contingut educatiu. No és una recomanació d'inversió.

#finances #financesencatala #inversio #estalvi #interescompost`,
  };
}
