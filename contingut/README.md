# Contingut d'Instagram de FACTOR OTC

Cadena per preparar publicacions d'Instagram amb dades reals de fons, en català, amb la mínima feina manual.
**Res es publica sol.** Cada peça passa per la teva revisió i només es publica quan tu executes l'ordre amb `--publicar`.

## Com funciona (cada setmana)

| Pas | Qui | Ordre / acció | Temps |
| --- | --- | --- | --- |
| 1. Actualitzar dades | Ordinador | `npm run contingut:dades` | 10 s |
| 2. Escriure la peça nova | Claude | Demana-ho al projecte: "fes la peça 07 sobre ..." | – |
| 3. Generar imatges i text | Ordinador | `npm run contingut` (o `npm run contingut -- 07`) | 10 s |
| 4. **Revisar** | **Tu** | Obre `contingut/sortida/<peça>/` i llegeix imatges i `text.txt` | 10 min |
| 5. Gravar el vídeo (opcional) | **Tu** | 30-60 s a càmera explicant el gràfic | 15 min |
| 6. Subtítols automàtics | Ordinador | `python3 contingut/video/subtitular.py video.mov` | 1-2 min |
| 7. Prova de publicació | Ordinador | `npm run contingut:publicar -- contingut/sortida/<peça>` | 5 s |
| 8. Publicar | **Tu decideixes** | el mateix amb `--publicar` al final | 1 min |

## Instal·lació (un sol cop, al Mac)

```bash
cd ~/roboadvisor-pro
npm install
npx playwright install chromium      # el navegador que dibuixa les imatges
brew install ffmpeg                  # per als vídeos
pip3 install faster-whisper          # transcripció en català, funciona sense internet un cop descarregat el model
```

## Què hi ha a cada carpeta

| Fitxer | Què fa |
| --- | --- |
| `marca.json` | Colors, lletra, nom d'usuari i avís legal. **Canvia `usuari` quan tinguis el compte.** |
| `peces/*.mjs` | Una peça = un fitxer: les diapositives i el text del post. Els números es calculen amb les dades, no s'escriuen a mà. |
| `dades/msci-world-eur.csv` | Valors liquidatius oficials diaris d'un ETF de l'MSCI World en euros (2009-2026), copiats de Supabase. |
| `lib/series.mjs` | Càlculs: caiguda màxima, recuperació, interès compost amb comissions. Tests a `__tests__/quant/contingutSeries.test.ts`. |
| `lib/render.mjs` | Converteix les diapositives en JPEG de 1080×1350 (l'únic format d'imatge que admet l'API d'Instagram) (format vertical d'Instagram). Tipus: `portada`, `xifra`, `grafic`, `taula`, `llista`, `text`, `lliure`, `tancament`. |
| `lib/revisio.mjs` | Revisió automàtica de línies vermelles (sota). Avisa, no corregeix. |
| `video/subtitular.py` | Transcriu el vídeo en català, posa subtítols grans paraula a paraula i el retalla a 1080×1920. |
| `publicar/instagram.mjs` | Puja les imatges i publica el carrusel o el reel amb l'API oficial de Meta. Per defecte només fa una prova. |
| `actualitzar-dades.mjs` | Torna a baixar els preus d'un fons des de Supabase. |

## Les 6 primeres peces

1. **Interès compost**: començar als 25 o als 35 amb 150 € al mes (supòsit del 5% anual).
2. **Cost de les comissions**: 0,2% vs 1,8% anual, 200 € al mes durant 30 anys.
3. **Què és un fons indexat**.
4. **Quant va caure? La covid**: −34% en un mes i 10 mesos per recuperar-se, amb la taula de 6 caigudes des del 2011.
5. **Fons d'emergència** abans d'invertir.
6. **Traspàs de fons** sense pagar impostos (IRPF, art. 94).

## Línies vermelles (abans de publicar qualsevol cosa)

Basades en la guia de la CNMV per a *finfluencers* (maig 2026). L'avís "no és una recomanació" **no protegeix** si el contingut ho és.

- [ ] Explica conceptes, dades històriques i càlculs. **Mai "compra X" ni "el millor fons és Y".**
- [ ] Si surt un producte com a exemple, digues que és un exemple i d'on surten les dades.
- [ ] Cap promesa de rendiment. Els rendiments futurs sempre són "supòsits", mai previsions.
- [ ] Als missatges privats, **cap resposta amb un producte concret** per a una persona concreta.
- [ ] Cap enllaç de referit ni codi de descompte de brókers mentre FACTOR OTC sigui una beta.
- [ ] No enllacis el registre de l'app des d'Instagram fins que hagis decidit el tema legal després del TFG.
- [ ] Res de cripto, forex, CFD ni trading.
- [ ] L'avís "Contingut educatiu. No és una recomanació d'inversió." al text i a l'última diapositiva.

## Connectar Instagram (quan vulguis començar)

1. Passa el compte d'Instagram a **compte professional** (Creador) i vincula'l a una pàgina de Facebook.
2. A [developers.facebook.com](https://developers.facebook.com) crea una app de tipus Empresa i afegeix-hi el producte **Instagram** (opció "API amb inici de sessió de Facebook").
3. Genera un token amb els permisos `instagram_basic`, `instagram_content_publish` i `pages_show_list`, i canvia'l per un **token de llarga durada** (dura 60 dies; cal renovar-lo).
4. Troba l'id del compte d'Instagram (`GET /me/accounts` → `instagram_business_account`).
5. Afegeix a `.env.local` (mai al codi ni a GitHub):

```
IG_USER_ID=...
IG_ACCESS_TOKEN=...
IG_API_VERSION=v23.0   # posa la versió actual que indiqui Meta
```

El script fa servir també `SUPABASE_URL` i `SUPABASE_SERVICE_ROLE_KEY` (ja els tens) per pujar les imatges a una cubeta pública `contingut` de Supabase, perquè Instagram les descarrega d'una URL. La primera publicació crea la cubeta. Les imatges que s'hi pugen són públiques: no hi posis res privat.

Meta canvia sovint els passos i els noms dels permisos: si alguna cosa no quadra, segueix la [guia oficial de publicació](https://developers.facebook.com/docs/instagram-platform/content-publishing/).

## Crear una peça nova

Copia la peça més semblant de `peces/`, canvia-li el número i el text, i executa `npm run contingut -- 07`.
O demana-ho a Claude al projecte: ja sap el format, les dades i les línies vermelles.
