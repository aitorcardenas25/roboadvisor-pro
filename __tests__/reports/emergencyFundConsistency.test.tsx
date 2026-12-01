// Regressió: el fons d'emergència ha de sortir igual a tot arreu.
// Una revisió externa d'un informe inicial real va trobar tres xifres que no
// lligaven: la primera pàgina deia 1.800 € (objectiu fix de 6 mesos), el balanç
// 3.700 € (estalvi declarat) i "liquiditat" 0 € (en realitat era el capital
// inicial a invertir). Ara hi ha una sola fórmula (lib/budget.ts → emergencyFund)
// que fan servir «Les meves finances», l'avís de la proposta i el PDF.
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { describe, expect, it } from 'vitest';
import { ManualReportPDF } from '@/components/pdf/ManualReportPDF';
import { proposalToReportInput, type ClientProposal } from '@/lib/proposalMath';
import { analyzeBudget, emergencyFund, monthlySpending, pickFinanceFields, type BudgetInput } from '@/lib/budget';
import { emergencyCheck } from '@/lib/proposalTemplates';

const items = [
  { isin: 'IE00BD0NCM55', name: 'iShares Developed World Index Fund', category: 'RV Global Indexada', risk: 5, weight: 80, ter: 0.12, beta: 1, platform: 'MyInvestor', justification: '', historicalReturn5Y: 11, historicalVolatility: 13 },
  { isin: 'IE00BYWYCC39', name: 'iShares Emerging Markets Index Fund', category: 'RV Emergents', risk: 6, weight: 20, ter: 0.2, beta: 0.8, platform: 'MyInvestor', justification: '', historicalReturn5Y: 5, historicalVolatility: 15 },
];
// Cas com el de la revisió: no hi ha capital inicial, només aportació mensual.
const proposal = {
  id: 'prop-ef', clientId: 'user-ef', version: 1, status: 'approved', items, horizon: 15, profile: 'agressiu',
  adminNote: '', objective: 'Jubilació', initialAmount: 0, monthlyAmount: 150,
  createdAt: '2026-11-25T10:00:00Z', updatedAt: '2026-11-25T10:00:00Z', approvedAt: '2026-11-25T10:00:00Z',
} as unknown as ClientProposal;
const personal = {
  monthlyNetIncome: 1200, monthlyFixedExpenses: 200, monthlyVariableExpenses: 60, monthlyDebtPayments: 40,
  monthlyExpenses: 260, currentSavings: 3700, employmentType: 'indefinit',
};

const eur = (n: number) => n.toLocaleString('ca-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0 }).replace(/\s/g, ' ');

async function pdfText(input: ReturnType<typeof proposalToReportInput>): Promise<string> {
  const buf = await renderToBuffer(React.createElement(ManualReportPDF, { data: input, generatedAt: '1 de desembre de 2026' }) as Parameters<typeof renderToBuffer>[0]);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.js');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: false, isEvalSupported: false }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    out.push(tc.items.map(it => ('str' in it ? it.str : '')).join(' '));
  }
  return out.join('\n').replace(/\s+/g, ' ');
}

describe('Fons d\'emergència: una sola fórmula', () => {
  it('emergencyFund: despeses (fixes + variables + deutes) × mesos segons la feina', () => {
    const spending = monthlySpending(personal);
    expect(spending).toBe(300);
    const ef = emergencyFund(spending, 3700, 'indefinit')!;
    expect(ef).toMatchObject({ monthsTarget: 6, targetAmount: 1800, current: 3700, monthsCovered: 12.3, gap: 0, progressPct: 100 });
    expect(emergencyFund(300, 3700, 'autonom')!.targetAmount).toBe(3600);
    expect(emergencyFund(null, 3700)).toBeNull();
    expect(emergencyFund(300, undefined)!.current).toBeNull();
  });

  it('Les meves finances, l\'avís de la proposta i l\'informe donen el mateix coixí', () => {
    const a = analyzeBudget(pickFinanceFields(personal) as BudgetInput)!;
    const ef = emergencyFund(monthlySpending(personal), personal.currentSavings, personal.employmentType)!;
    expect(a.emergency.targetAmount).toBe(ef.targetAmount);
    expect(a.emergency.monthsTarget).toBe(ef.monthsTarget);
    const check = emergencyCheck(personal);
    expect(check.months).toBe(ef.monthsCovered);
    expect(check.targetMonths).toBe(ef.monthsTarget);
    // L'informe fa servir les mateixes despeses (amb les quotes de deutes)
    const input = proposalToReportInput(proposal, { name: 'Client Prova', email: 'prova@example.com' }, personal);
    expect(input.monthlyExpenses).toBe(300);
    expect(input.fondEmergencia).toBe(3700);
    expect(input.employmentType).toBe('indefinit');
  });

  it('PDF: objectiu, estalvi i capital inicial no es contradiuen', async () => {
    const input = proposalToReportInput(proposal, { name: 'Client Prova', email: 'prova@example.com' }, personal);
    const text = await pdfText(input);
    // La primera pàgina (PROTEGIR) diu estalvi actual DE objectiu, igual que el balanç
    expect(text).toContain(`${eur(3700)} de ${eur(1800)}`);
    expect(text).toContain(`Estalvi líquid (fons d'emergència) ${eur(3700)} · 12,3 mesos`);
    expect(text).toContain(`Objectiu del fons d'emergència ${eur(1800)} · 6 mesos`);
    // El capital a invertir ja no es diu "liquiditat"
    expect(text).not.toContain('Liquiditat / capital per invertir');
    expect(text).toContain(`Capital inicial a invertir ${eur(0)}`);
    // Autonomia = estalvi / despeses, la mateixa xifra a tot arreu (no el capital inicial)
    expect(text).toContain('12,3 mesos de despeses');
    expect(text).not.toMatch(/Autonomia[^.]*\b0 mesos/);
  }, 30000);

  it('PDF: autònom → objectiu de 12 mesos a totes les seccions', async () => {
    const input = proposalToReportInput(proposal, { name: 'Client Prova', email: 'prova@example.com' }, { ...personal, employmentType: 'autonom' });
    const text = await pdfText(input);
    expect(text).toContain(`${eur(3700)} de ${eur(3600)}`);
    expect(text).toContain(`Objectiu del fons d'emergència ${eur(3600)} · 12 mesos`);
    expect(text).toContain(`Mantenir ${eur(3600)} en compte remunerat o fons monetari (12 mesos de despeses)`);
    expect(text).not.toContain('6 mesos de despeses');
  }, 30000);

  it('PDF: si no es pot calcular el coixí (despeses 0), l\'estalvi declarat es continua mostrant', async () => {
    // Sense despeses el perfil financer ni es pinta; amb despeses 0 sí, però no hi ha objectiu.
    const noExp = { monthlyNetIncome: 1200, monthlyExpenses: 0, currentSavings: 3700, employmentType: 'indefinit' };
    const input = proposalToReportInput(proposal, { name: 'Client Prova', email: 'prova@example.com' }, noExp);
    const text = await pdfText(input);
    expect(text).toMatch(new RegExp(`Estalvi líquid \\(fons d'emergència\\) ${eur(3700)}`));
    expect(text).not.toContain(`${eur(3700)} de ${eur(0)}`);
  }, 30000);
});
