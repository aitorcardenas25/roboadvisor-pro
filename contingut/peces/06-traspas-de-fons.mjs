export default function peca() {
  return {
    serie: 'Fiscalitat fàcil',
    diapositives: [
      { tipus: 'portada', titol: 'El traspàs de fons: canviar de fons sense pagar impostos.', sub: 'Un avantatge fiscal que molta gent no coneix.' },
      { tipus: 'text', titol: 'Normalment, vendre = pagar', text: 'Si vens una inversió amb guanys, **tributes** per aquests guanys a la declaració de la renda.' },
      { tipus: 'text', titol: 'Amb fons d\'inversió, no cal', text: 'Si passes els diners **directament d\'un fons a un altre** (un traspàs), no pagues res fins que algun dia en treguis els diners de veritat.' },
      { tipus: 'llista', titol: 'Com es fa', punts: [
        'El demanes a la **plataforma del fons nou**, no a la del vell.',
        'Ells s\'encarreguen de moure els diners. Tu no els toques.',
        'Tarda uns dies, i durant aquest temps estàs fora del mercat.',
      ] },
      { tipus: 'llista', titol: 'Ull amb això', punts: [
        'Els **ETF** en general **no** tenen aquest avantatge, encara que s\'assemblin a un fons.',
        'No és fer desaparèixer l\'impost: només l\'**ajornes** fins que vengis.',
        'Cada cas fiscal és diferent: en cas de dubte, pregunta a un assessor fiscal.',
      ] },
      { tipus: 'tancament', titol: 'Traspàs = canviar de fons sense passar per Hisenda (encara).', fonts: 'Llei 35/2006 de l\'IRPF, art. 94' },
    ],
    text: `Sabies que pots canviar d'un fons d'inversió a un altre sense pagar impostos?

Es diu traspàs: els diners passen directament d'un fons a l'altre i l'impost s'ajorna fins que vengis de veritat. Els ETF, en general, no tenen aquest avantatge.

Font: Llei de l'IRPF, art. 94. Cada cas fiscal és diferent.

Contingut educatiu. No és una recomanació d'inversió.

#financesencatala #fiscalitat #fonsdinversio #irpf #finances`,
  };
}
