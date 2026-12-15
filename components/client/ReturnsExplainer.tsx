// Per què hi ha dues rendibilitats diferents (Patrimoni vs. Cartera i taula per períodes).
// Totes dues són correctes; mesuren coses diferents. Text per a clients sense coneixements.
export default function ReturnsExplainer({ className = '' }: { className?: string }) {
  return (
    <details className={`text-xs text-ink-muted ${className}`}>
      <summary className="cursor-pointer hover:text-ink-soft">Per què veig dues rendibilitats diferents?</summary>
      <div className="mt-2 space-y-2 leading-relaxed">
        <p>
          <strong className="text-ink-soft">Guany sobre el que hi has posat</strong>: tot el que has guanyat dividit
          pels diners que hi has posat. Respon a «quant he guanyat amb els meus diners?».
        </p>
        <p>
          <strong className="text-ink-soft">Rendibilitat sense comptar les aportacions</strong> (la xifra gran de
          «Rendibilitat de les inversions» a Patrimoni i la de la taula per períodes de Cartera): com han anat els fons, mes a mes, sense que hi influeixi quan hi has posat diners.
          És la que es pot comparar amb un índex o amb un altre fons.
        </p>
        <p>
          Si poses diners just abans que el mercat pugi, la primera surt més alta; si els poses abans d&apos;una baixada, més
          baixa. Per això no coincideixen. Totes dues són correctes.
        </p>
      </div>
    </details>
  );
}
