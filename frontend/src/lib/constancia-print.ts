// Printable constancia de estudios, from what was saved when it was issued (its
// folio and data never change on reprint). Same approach as the kárdex: HTML in a
// hidden iframe and window.print() — «Guardar como PDF» gives the PDF.
import { fetchCampusLogo } from "@/lib/campus-logo";

export interface ConstanciaPayload {
  alumno: string;
  curp: string;
  matricula: string;
  notas?: string;
  programa?: string;
  nivel?: string;
  rvoe?: string;
  modalidad?: string;
  institucion?: string;
  cuatrimestre?: number;
  grupo?: string;
  ciclo?: string;
  inicio?: string; // YYYY-MM-DD
  fin?: string;
  plantel?: string;
  plantel_id?: string;
  sexo?: string | null; // F / M
  firmantes?: { nombre: string; cargo: string }[];
}

const ORDINALS = [
  "", "primer", "segundo", "tercer", "cuarto", "quinto", "sexto", "séptimo", "octavo",
  "noveno", "décimo", "undécimo", "duodécimo",
];

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** «2027-01-08» → «8 de enero de 2027» (a calendar date: no time zone shift). */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const STYLE = `
  @page { size: letter; margin: 22mm 24mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { font-family: Georgia, "Times New Roman", serif; font-size: 13px; color: #000; line-height: 1.7; }
  header { display: flex; align-items: center; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 8px; }
  .logo { height: 20mm; width: auto; }
  .inst { text-align: right; font-family: Arial, sans-serif; }
  .inst b { font-size: 15px; display: block; }
  .inst span { font-size: 11px; color: #333; }
  .folio { text-align: right; font-family: Arial, sans-serif; font-size: 11px; margin-top: 10px; }
  h1 { text-align: center; letter-spacing: 4px; font-size: 18px; margin: 28px 0 22px; }
  .to { font-weight: bold; margin-bottom: 14px; }
  p.body { text-align: justify; margin: 0 0 14px; }
  .place { margin-top: 22px; }
  .signs { display: flex; justify-content: space-around; gap: 24px; margin-top: 70px; }
  .sign { text-align: center; min-width: 60mm; }
  .sign .line { border-top: 1px solid #000; margin-bottom: 4px; }
  .sign b { display: block; }
  .foot { margin-top: 40px; font-family: Arial, sans-serif; font-size: 9.5px; color: #555; text-align: center; }
`;

function html(d: ConstanciaPayload, folio: string, issuedAt: string, logo: string): string {
  const female = d.sexo === "F";
  const enrolled = d.sexo === "F" ? "inscrita" : d.sexo === "M" ? "inscrito" : "inscrito(a)";
  const ord = d.cuatrimestre ? ORDINALS[d.cuatrimestre] ?? `${d.cuatrimestre}.º` : "";
  const programa = d.programa ?? "";
  const signers = d.firmantes?.length ? d.firmantes : [{ nombre: "", cargo: "Dirección del plantel" }];
  const issued = longDate(issuedAt.slice(0, 10));
  return `
    <header>
      <img class="logo" src="${logo}" alt="Logo">
      <div class="inst"><b>${esc(d.institucion || "INUE")}</b><span>Plantel ${esc(d.plantel ?? "")}</span></div>
    </header>
    <div class="folio">Folio: <b>${esc(folio)}</b></div>
    <h1>CONSTANCIA DE ESTUDIOS</h1>
    <div class="to">A QUIEN CORRESPONDA:</div>
    <p class="body">
      Por medio de la presente se hace constar que ${female ? "la alumna" : d.sexo === "M" ? "el alumno" : "el (la) alumno(a)"}
      <b>${esc(d.alumno)}</b>, con matrícula <b>${esc(d.matricula)}</b> y CURP <b>${esc(d.curp)}</b>,
      se encuentra ${enrolled} en el <b>${esc(ord)} cuatrimestre</b> (grupo ${esc(d.grupo ?? "")})
      de la carrera <b>${esc(programa)}</b>${d.modalidad ? `, modalidad ${esc(d.modalidad.replace("_", " "))}` : ""},
      ${d.rvoe ? `con Reconocimiento de Validez Oficial de Estudios (RVOE) número <b>${esc(d.rvoe)}</b>,` : ""}
      en el plantel ${esc(d.plantel ?? "")}, durante el ciclo escolar <b>${esc(d.ciclo ?? "")}</b>, que inició el
      <b>${d.inicio ? longDate(d.inicio) : ""}</b> y termina el <b>${d.fin ? longDate(d.fin) : ""}</b>.
    </p>
    ${d.notas ? `<p class="body">${esc(d.notas)}</p>` : ""}
    <p class="body">
      Se extiende la presente a petición ${female ? "de la interesada" : d.sexo === "M" ? "del interesado" : "de la parte interesada"}
      para los fines que a ${female ? "ella" : d.sexo === "M" ? "él" : "quien"} convengan.
    </p>
    <p class="place">${esc(d.plantel ?? "")}, a ${issued}.</p>
    <div class="signs">
      ${signers
        .map(
          (s) => `<div class="sign"><div class="line"></div><b>${esc(s.nombre)}</b>${esc(s.cargo)}</div>`,
        )
        .join("")}
    </div>
    <div class="foot">Documento con folio ${esc(folio)}, registrado en el sistema escolar el ${issued}.</div>
  `;
}

export async function printConstancia(payload: string, folio: string, issuedAt: string) {
  const d = JSON.parse(payload) as ConstanciaPayload;
  const logo = (await fetchCampusLogo(d.plantel_id))?.dataUrl ?? "/logo-inue.svg";
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(iframe);
  const win = iframe.contentWindow!;
  const doc = win.document;
  doc.open();
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>Constancia ${esc(folio)}</title><style>${STYLE}</style></head><body>${html(d, folio, issuedAt, logo)}</body></html>`,
  );
  doc.close();
  const cleanup = () => setTimeout(() => iframe.remove(), 500);
  win.onafterprint = cleanup;
  const fire = () => {
    win.focus();
    win.print();
    cleanup();
  };
  const img = doc.querySelector("img");
  if (img && !img.complete) {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      fire();
    };
    img.addEventListener("load", go);
    img.addEventListener("error", go);
    setTimeout(go, 1500);
  } else {
    setTimeout(fire, 200);
  }
}

export { html as constanciaHtml, STYLE as CONSTANCIA_STYLE };
