// lib/proposalExcel.ts
// Excel de la proposta de cartera: resum, fons amb imports i projecció any a any.
import ExcelJS from 'exceljs';
import { proposalStats, type ClientProposal } from './proposalMath';
import { allocationBreakdown, allocationNote, assetTypeLabel, classifyFund, managementLabel } from './fundClassification';

const GREEN = 'FF14281D';
const GOLD  = 'FFC9A84C';
const EUR   = '#,##0.00 "€"';
const PCT   = '0.00" %"';

function header(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GREEN } }; });
}

export async function buildProposalWorkbook(p: ClientProposal, clientName: string): Promise<Buffer> {
  const s = proposalStats(p);
  const al = allocationBreakdown(p.items);
  const share = (n: number) => Math.round(n * 10) / 10;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FACTOR OTC';
  wb.created = new Date();

  // ── Resum ──
  const r = wb.addWorksheet('Resum');
  r.columns = [{ width: 34 }, { width: 28 }];
  r.addRow(['FACTOR OTC · Proposta de cartera']).font = { bold: true, size: 14, color: { argb: GREEN } };
  r.addRow([]);
  // Sense dades verificades de tots els fons no s'escriu cap xifra de rendiment
  type Row = [string, string | number, string?];
  const perf = (r: Row): Row[] => [s.complete ? r : [r[0], 'Dades no disponibles']];
  const rows: Row[] = [
    ['Client', clientName],
    ['Versió', p.version],
    ['Estat', p.status === 'approved' ? 'Aprovada' : 'Esborrany'],
    ['Data d\'aprovació', p.approvedAt ? new Date(p.approvedAt).toLocaleDateString('ca-ES') : '—'],
    ['Perfil', p.profile],
    ['Objectiu', p.objective || '—'],
    ['Horitzó (anys)', p.horizon],
    ['Import inicial', p.initialAmount, EUR],
    ['Aportació mensual', p.monthlyAmount, EUR],
    ...perf(['Rendiment brut (anual)', s.grossReturn, PCT]),
    ['Cost (TER) ponderat', s.ter, PCT],
    ...perf(['Rendiment net (anual)', s.netReturn, PCT]),
    ...perf(['Volatilitat (anual)', s.volatility, PCT]),
    ['Risc SRRI ponderat (1–7)', Number(s.risk.toFixed(1))],
    ['Renda variable (% cartera)', share(al.equity), PCT],
    [al.moneyMarket > 0.05 ? `Renda fixa (% cartera, inclou ${share(al.moneyMarket)} % monetari)` : 'Renda fixa (% cartera)', share(al.fixedIncome), PCT],
    ...(al.other > 0.05 ? [['Altres actius (% cartera)', share(al.other), PCT] as Row] : []),
    ...(al.unknownAsset > 0.05 ? [['Sense classificar (classe d\'actiu)', share(al.unknownAsset), PCT] as Row] : []),
    ['Gestió passiva (% cartera)', share(al.passive), PCT],
    ['Gestió activa (% cartera)', share(al.active), PCT],
    ...(al.unknownStyle > 0.05 ? [['Sense classificar (estil de gestió)', share(al.unknownStyle), PCT] as Row] : []),
    [`Total aportat en ${p.horizon} anys`, s.totalInvested, EUR],
    ...perf(['Escenari desfavorable (P10)', s.p10, EUR]),
    ...perf(['Escenari central (P50)', s.p50, EUR]),
    ...perf(['Escenari favorable (P90)', s.p90, EUR]),
    ...perf(['Probabilitat d\'acabar amb menys diners dels aportats', s.probabilityOfLoss, PCT]),
    ...perf(['Un mal any (1 de cada 20), rendiment en 12 mesos', s.badYearReturn, PCT]),
  ];
  for (const [k, v, fmt] of rows) {
    const row = r.addRow([k, v]);
    row.getCell(1).font = { color: { argb: 'FF6C6C6C' } };
    if (fmt) row.getCell(2).numFmt = fmt;
  }
  if (p.adminNote) { r.addRow([]); r.addRow(['Nota de l\'assessor']).font = { bold: true }; r.addRow([p.adminNote]); }
  r.addRow([]);
  r.addRow([allocationNote(al)]).font = { italic: true, size: 9, color: { argb: 'FF6C6C6C' } };
  r.addRow([
    'Rendibilitats i volatilitats històriques anualitzades de cada fons (catàleg o fitxa del fons). ' +
    'Escenaris P10/P50/P90 = percentils de 2.000 simulacions Monte Carlo (el P10 pot quedar per sota del capital aportat; no és el pitjor cas possible). ' +
    'Rendiments passats no garanteixen rendiments futurs.',
  ]).font = { italic: true, size: 9, color: { argb: 'FF6C6C6C' } };
  if (!s.complete) {
    r.addRow([`Falten dades reals de ${s.missing.length} fons: no s'inclouen xifres de rendiment ni projecció.`]).font = { italic: true, size: 9, color: { argb: GOLD } };
  }

  // ── Fons ──
  const f = wb.addWorksheet('Fons');
  f.columns = [
    { header: 'ISIN', width: 15 }, { header: 'Fons', width: 48 }, { header: 'Categoria', width: 24 },
    { header: 'Classe d\'actiu', width: 18 }, { header: 'Gestió', width: 15 },
    { header: 'Pes (%)', width: 9 }, { header: 'Import inicial (€)', width: 17 }, { header: 'Aportació mensual (€)', width: 19 },
    { header: 'SRRI', width: 6 }, { header: 'TER (%)', width: 9 }, { header: 'Plataforma', width: 18 }, { header: 'Justificació', width: 60 },
  ];
  header(f.getRow(1));
  for (const x of p.items) {
    const cl = classifyFund(x.isin, x.category, x.name);
    const row = f.addRow([
      x.isin, x.name, x.category, assetTypeLabel(cl), managementLabel(cl), x.weight,
      p.initialAmount * x.weight / 100, p.monthlyAmount * x.weight / 100,
      x.risk, x.ter, x.platform, x.justification,
    ]);
    row.getCell(7).numFmt = EUR; row.getCell(8).numFmt = EUR; row.getCell(10).numFmt = '0.00';
    row.getCell(12).alignment = { wrapText: true, vertical: 'top' };
  }
  const tot = f.addRow([
    '', 'Total', '', `RV ${share(al.equity)} % · RF ${share(al.fixedIncome)} %`, `Passiva ${share(al.passive)} % · Activa ${share(al.active)} %`,
    s.totalWeight, p.initialAmount, p.monthlyAmount, '', s.ter,
  ]);
  tot.font = { bold: true };
  tot.getCell(7).numFmt = EUR; tot.getCell(8).numFmt = EUR; tot.getCell(10).numFmt = '0.00';

  // ── Projecció ──
  const y = wb.addWorksheet('Projecció');
  y.columns = [
    { header: 'Any', width: 8 }, { header: 'Aportat (€)', width: 16 },
    { header: 'Desfavorable P10 (€)', width: 20 }, { header: 'Central P50 (€)', width: 18 }, { header: 'Favorable P90 (€)', width: 18 },
  ];
  header(y.getRow(1));
  const startYear = new Date(p.approvedAt ?? p.updatedAt).getFullYear();
  if (!s.complete) y.addRow(['Projecció no disponible: falten dades de rendiment verificades.']);
  else for (const pt of s.yearly) {
    const row = y.addRow([startYear + pt.year, pt.invested, pt.p10, pt.p50, pt.p90]);
    for (let c = 2; c <= 5; c++) row.getCell(c).numFmt = EUR;
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
