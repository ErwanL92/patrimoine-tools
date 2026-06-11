import { useState, useMemo, useEffect, useCallback, useRef } from "react";

// ─── Palette ──────────────────────────────────────────────────────────────────
const C = {
  bg: "#0D1117", surface: "#161B27", card: "#1E2436", border: "#2A3050",
  accent: "#5B8DEF", accentSoft: "#5B8DEF18", accentLight: "#7FAAFF",
  success: "#26C987", successSoft: "#26C98718",
  warning: "#F0A732", warningSoft: "#F0A73218",
  danger: "#EF5757", dangerSoft: "#EF575718",
  text: "#E6EAF4", muted: "#7A84A0", subtle: "#252B42",
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
const EUR = (n) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n || 0);
const PCT = (n) => `${(n || 0).toFixed(1)} %`;
const sign = (n) => (n >= 0 ? "+" : "");
const DPE_COLORS = { A: "#2DD4A0", B: "#6ECF6E", C: "#C8D44E", D: "#F0A732", E: "#E8732A", F: "#E84A2A", G: "#C41A1A" };
const DPE_ALERT = { A: false, B: false, C: false, D: false, E: true, F: true, G: true };
const STORAGE_KEY = "immo-analyser-biens-v1";

function calcMens(capital, taux, ass, duree) {
  const r = taux / 100 / 12, n = duree * 12;
  const credit = capital * (r / (1 - Math.pow(1 + r, -n)));
  const assurance = (capital * ass) / 100 / 12;
  return { credit, assurance, total: credit + assurance };
}

function valeurEtat(surface, prixMarche, travaux) {
  const decote = travaux > 40000 ? 0.30 : travaux > 20000 ? 0.20 : travaux > 5000 ? 0.10 : 0;
  return surface * prixMarche * (1 - decote);
}

function computeScore(data) {
  const weights = [
    { val: data.cashflow >= 0, w: 2 },
    { val: data.cashflow >= 200, w: 1 },
    { val: data.endBrut <= 35, w: 1.5 },
    { val: data.rendBrut >= 6, w: 1 },
    { val: data.rendBrut >= 8, w: 0.5 },
    { val: data.cashflowM1 >= 0, w: 1 },
    { val: data.ecartMarche <= 0, w: 1 },
    { val: !DPE_ALERT[data.dpe], w: 0.5 },
    { val: data.rendNet >= 4, w: 0.5 },
    { val: data.endDiff <= 20, w: 1 },
  ];
  const total = weights.reduce((a, b) => a + b.w, 0);
  const score = weights.reduce((a, { val, w }) => a + (val ? w : 0), 0);
  return Math.round((score / total) * 10 * 10) / 10;
}

function scoreColor(s) {
  return s >= 7 ? C.success : s >= 5 ? C.warning : C.danger;
}

// ─── Default bien ─────────────────────────────────────────────────────────────
const DEFAULT_BIEN = {
  nom: "Nouveau bien", adresse: "", ville: "",
  prixAchat: 200000, apport: 33000, travaux: 50000, mobilier: 10000,
  travauxCopro: 0, parkingPrix: 0, duree: 25, tauxInteret: 3.7, tauxAss: 0.36,
  revenus: 10000, autresMens: 0,
  typeLocation: "colocation", nbUnites: 4, loyerUnite: 530, loyerParking: 0,
  tauxVacance: 10, gestionAgence: false, tauxGestion: 8, avecGLI: false, tauxGLI: 3,
  taxeFonciere: 1500, chargesCopro: 2400, assurancePNO: 300, cfe: 400,
  provisions: 1000, internet: 0,
  surface: 80, prixMarche: 3500, dpe: "C", anneeConstruction: 1980,
  notes: "",
};

// ─── Calcul ───────────────────────────────────────────────────────────────────
function computeBien(b) {
  const fraisNotaire = Math.round(b.prixAchat * 0.08);
  const totalOp = b.prixAchat + b.travaux + b.mobilier + fraisNotaire + b.travauxCopro + b.parkingPrix;
  const credit = totalOp - b.apport;
  const { credit: mensCredit, assurance: mensAss, total: mensTotal } = calcMens(credit, b.tauxInteret, b.tauxAss, b.duree);
  const recettesBrutes = (b.nbUnites * b.loyerUnite + b.loyerParking) * (1 - b.tauxVacance / 100);
  const fraisGestion = b.gestionAgence ? recettesBrutes * (b.tauxGestion / 100) : 0;
  const gliMensuel = b.avecGLI ? recettesBrutes * (b.tauxGLI / 100) : 0;
  const chargesFixesMois = (b.taxeFonciere + b.chargesCopro + b.assurancePNO + b.cfe + b.provisions + b.internet) / 12;
  const totalChargesMois = chargesFixesMois + fraisGestion + gliMensuel;
  const recettesNettes = recettesBrutes - totalChargesMois;
  const cashflow = recettesNettes - mensTotal;
  const recettesM1 = ((b.nbUnites - 1) * b.loyerUnite + b.loyerParking) * (1 - b.tauxVacance / 100) - totalChargesMois;
  const cashflowM1 = recettesM1 - mensTotal;
  const endBrut = ((mensTotal + b.autresMens) / b.revenus) * 100;
  const loyers70 = recettesBrutes * 0.7;
  const endDiff = Math.max(0, (mensTotal + b.autresMens - loyers70) / b.revenus) * 100;
  const rendBrut = ((recettesBrutes * 12) / totalOp) * 100;
  const rendNet = ((recettesNettes * 12) / totalOp) * 100;
  const valeurRenove = b.surface * b.prixMarche;
  const valeurActuelle = valeurEtat(b.surface, b.prixMarche, b.travaux);
  const ecartMarche = ((b.prixAchat - valeurActuelle) / valeurActuelle) * 100;
  const prixM2Achat = b.surface > 0 ? b.prixAchat / b.surface : 0;
  const val10 = totalOp * Math.pow(1.02, 10);
  const cfCumul10 = cashflow * 12 * 10;
  const r = b.tauxInteret / 100 / 12, n = b.duree * 12;
  const capitalRestant10 = credit * (Math.pow(1 + r, n) - Math.pow(1 + r, 120)) / (Math.pow(1 + r, n) - 1);
  const patrimoineNet10 = val10 - capitalRestant10;
  const prixOffreJustifie = valeurRenove - b.travaux - b.mobilier - fraisNotaire - valeurRenove * 0.10;
  const prixOffreCopro = prixOffreJustifie - b.travauxCopro;
  const score = computeScore({ cashflow, cashflowM1, endBrut, endDiff, rendBrut, rendNet, ecartMarche, dpe: b.dpe });
  return {
    fraisNotaire, totalOp, credit, mensCredit, mensAss, mensTotal,
    recettesBrutes, recettesNettes, totalChargesMois, chargesFixesMois,
    cashflow, cashflowM1, endBrut, endDiff, rendBrut, rendNet,
    valeurRenove, valeurActuelle, ecartMarche, prixM2Achat,
    val10, cfCumul10, patrimoineNet10, fraisGestion, gliMensuel,
    prixOffreJustifie, prixOffreCopro, netVendeur: prixOffreCopro, score,
  };
}

// ─── UI Atoms ─────────────────────────────────────────────────────────────────
const Lbl = ({ t }) => (
  <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.muted, marginBottom: 5 }}>{t}</div>
);

function NumInput({ lbl, value, onChange, step = 1000, min = 0, suffix = "€", info }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <Lbl t={lbl} />
        {info && <span style={{ fontSize: 10, color: C.muted, fontStyle: "italic" }}>{info}</span>}
      </div>
      <div style={{ position: "relative" }}>
        <input type="number" value={value} min={min} step={step}
          onChange={(e) => onChange(Number(e.target.value))}
          style={{ width: "100%", boxSizing: "border-box", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 7, color: C.text, padding: "8px 34px 8px 11px", fontSize: 13, fontFamily: "inherit", outline: "none" }} />
        <span style={{ position: "absolute", right: 9, top: "50%", transform: "translateY(-50%)", color: C.muted, fontSize: 11, pointerEvents: "none" }}>{suffix}</span>
      </div>
    </div>
  );
}

function TextInput({ lbl, value, onChange, placeholder }) {
  return (
    <div style={{ marginBottom: 12 }}>
      {lbl && <Lbl t={lbl} />}
      <input type="text" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
        style={{ width: "100%", boxSizing: "border-box", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 7, color: C.text, padding: "8px 11px", fontSize: 13, fontFamily: "inherit", outline: "none" }} />
    </div>
  );
}

function TextArea({ lbl, value, onChange }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <Lbl t={lbl} />
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={3}
        style={{ width: "100%", boxSizing: "border-box", background: C.surface, border: `1px solid ${C.border}`, borderRadius: 7, color: C.text, padding: "8px 11px", fontSize: 13, fontFamily: "inherit", outline: "none", resize: "vertical" }} />
    </div>
  );
}

function Toggle({ lbl, value, onChange }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
      <span style={{ fontSize: 12, color: C.text }}>{lbl}</span>
      <div onClick={() => onChange(!value)} style={{ width: 38, height: 21, background: value ? C.accent : C.border, borderRadius: 11, cursor: "pointer", position: "relative", transition: "background 0.2s", flexShrink: 0 }}>
        <div style={{ width: 15, height: 15, background: "#fff", borderRadius: 8, position: "absolute", top: 3, left: value ? 20 : 3, transition: "left 0.2s" }} />
      </div>
    </div>
  );
}

function SelectRow({ lbl, options, value, onChange }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <Lbl t={lbl} />
      <div style={{ display: "flex", gap: 5 }}>
        {options.map((o) => (
          <button key={o.val} onClick={() => onChange(o.val)}
            style={{ flex: 1, padding: "7px 3px", fontSize: 10, fontWeight: 700, borderRadius: 6, border: `1px solid ${value === o.val ? C.accent : C.border}`, background: value === o.val ? C.accentSoft : C.surface, color: value === o.val ? C.accent : C.muted, cursor: "pointer", fontFamily: "inherit" }}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function KPI({ lbl, val, sub, color = C.text, big }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: "13px 14px" }}>
      <Lbl t={lbl} />
      <div style={{ fontSize: big ? 22 : 17, fontWeight: 800, color, fontVariantNumeric: "tabular-nums" }}>{val}</div>
      {sub && <div style={{ fontSize: 10, color: C.muted, marginTop: 3 }}>{sub}</div>}
    </div>
  );
}

function Row({ lbl, val, color, bold, border = true }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", borderBottom: border ? `1px solid ${C.border}` : "none" }}>
      <span style={{ fontSize: 12, color: bold ? C.text : C.muted }}>{lbl}</span>
      <span style={{ fontSize: 12, fontWeight: bold ? 800 : 500, color: color || (bold ? C.accentLight : C.text) }}>{val}</span>
    </div>
  );
}

function Chip({ ok, warn, label: txt, val }) {
  const color = ok ? C.success : warn ? C.warning : C.danger;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", background: ok ? C.successSoft : warn ? C.warningSoft : C.dangerSoft, border: `1px solid ${color}33`, borderRadius: 8, padding: "8px 11px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 12 }}>{ok ? "✓" : warn ? "⚠" : "✗"}</span>
        <span style={{ fontSize: 11, color: C.text }}>{txt}</span>
      </div>
      <span style={{ fontSize: 11, fontWeight: 800, color }}>{val}</span>
    </div>
  );
}

function Block({ title, color, children }) {
  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: 14, marginBottom: 12 }}>
      <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: "0.12em", textTransform: "uppercase", color: color || C.accent, marginBottom: 10, paddingBottom: 8, borderBottom: `1px solid ${C.border}` }}>{title}</div>
      {children}
    </div>
  );
}

function ScoreCircle({ score }) {
  const color = scoreColor(score);
  const r = 32, circ = 2 * Math.PI * r;
  const dash = (score / 10) * circ;
  return (
    <div style={{ position: "relative", width: 80, height: 80 }}>
      <svg width="80" height="80" style={{ transform: "rotate(-90deg)" }}>
        <circle cx="40" cy="40" r={r} fill="none" stroke={C.border} strokeWidth="6" />
        <circle cx="40" cy="40" r={r} fill="none" stroke={color} strokeWidth="6"
          strokeDasharray={`${dash} ${circ}`} strokeLinecap="round" style={{ transition: "stroke-dasharray 0.5s" }} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
        <div style={{ fontSize: 20, fontWeight: 900, color, lineHeight: 1 }}>{score}</div>
        <div style={{ fontSize: 8, color: C.muted, fontWeight: 700 }}>/10</div>
      </div>
    </div>
  );
}

// ─── Export PDF ───────────────────────────────────────────────────────────────
function exportPDF(bien, calc) {
  const color = (v, ok, warn) => v >= ok ? "#26C987" : v >= warn ? "#F0A732" : "#EF5757";
  const cfC = calc.cashflow >= 0 ? "#26C987" : calc.cashflow > -300 ? "#F0A732" : "#EF5757";
  const scoreC = scoreColor(calc.score);

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<title>Fiche Bien — ${bien.nom}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Helvetica Neue', Arial, sans-serif; background: #fff; color: #1a1a2e; padding: 32px; font-size: 13px; }
  h1 { font-size: 22px; font-weight: 900; color: #1a1a2e; margin-bottom: 4px; }
  .subtitle { color: #7A84A0; font-size: 11px; margin-bottom: 24px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 24px; border-bottom: 2px solid #2A3050; padding-bottom: 16px; }
  .score { text-align: center; }
  .score-num { font-size: 36px; font-weight: 900; color: ${scoreC}; line-height: 1; }
  .score-label { font-size: 10px; color: #7A84A0; text-transform: uppercase; letter-spacing: 0.1em; }
  .cf-big { font-size: 28px; font-weight: 900; color: ${cfC}; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 16px; }
  .grid3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 10px; margin-bottom: 16px; }
  .block { background: #f8f9fc; border: 1px solid #e0e4f0; border-radius: 10px; padding: 14px; }
  .block-title { font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: #5B8DEF; margin-bottom: 10px; padding-bottom: 6px; border-bottom: 1px solid #e0e4f0; }
  .row { display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid #eef0f8; font-size: 12px; }
  .row:last-child { border-bottom: none; }
  .row .label { color: #7A84A0; }
  .row .val { font-weight: 700; }
  .kpi { background: #fff; border: 1px solid #e0e4f0; border-radius: 8px; padding: 10px 12px; }
  .kpi-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.08em; color: #7A84A0; margin-bottom: 4px; }
  .kpi-val { font-size: 16px; font-weight: 900; }
  .chip { display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; border-radius: 6px; margin-bottom: 5px; font-size: 11px; }
  .chip-ok { background: #26C98712; border: 1px solid #26C98733; }
  .chip-warn { background: #F0A73212; border: 1px solid #F0A73233; }
  .chip-ko { background: #EF575712; border: 1px solid #EF575733; }
  .notes { background: #fffbf0; border: 1px solid #F0A73244; border-radius: 8px; padding: 12px; font-size: 12px; color: #666; line-height: 1.6; margin-top: 12px; }
  .footer { margin-top: 20px; font-size: 10px; color: #aaa; text-align: center; border-top: 1px solid #e0e4f0; padding-top: 12px; }
  .dpe-badge { display: inline-block; padding: 3px 10px; border-radius: 4px; font-weight: 800; font-size: 13px; color: #fff; background: ${DPE_COLORS[bien.dpe]}; }
  @media print { body { padding: 16px; } }
</style>
</head>
<body>
<div class="header">
  <div>
    <h1>${bien.nom}</h1>
    <div class="subtitle">${bien.adresse || ""}${bien.adresse && bien.ville ? " — " : ""}${bien.ville || ""} • Généré le ${new Date().toLocaleDateString("fr-FR")}</div>
    <div class="cf-big">${sign(calc.cashflow)}${EUR(calc.cashflow)}/mois</div>
    <div style="font-size:11px;color:#7A84A0;margin-top:2px">Cashflow mensuel net</div>
  </div>
  <div class="score">
    <div class="score-num">${calc.score}</div>
    <div class="score-label">Score / 10</div>
    <div style="margin-top:8px;font-size:11px;font-weight:700;color:${scoreC}">${calc.score >= 7 ? "Excellent" : calc.score >= 5 ? "Correct" : "À retravailler"}</div>
  </div>
</div>

<div class="grid3">
  <div class="kpi"><div class="kpi-label">Total opération</div><div class="kpi-val">${EUR(calc.totalOp)}</div></div>
  <div class="kpi"><div class="kpi-label">Crédit</div><div class="kpi-val">${EUR(calc.credit)}</div></div>
  <div class="kpi"><div class="kpi-label">Mensualité</div><div class="kpi-val" style="color:#F0A732">${EUR(calc.mensTotal)}/mois</div></div>
  <div class="kpi"><div class="kpi-label">Rendement brut</div><div class="kpi-val" style="color:#5B8DEF">${PCT(calc.rendBrut)}</div></div>
  <div class="kpi"><div class="kpi-label">Rendement net</div><div class="kpi-val" style="color:#5B8DEF">${PCT(calc.rendNet)}</div></div>
  <div class="kpi"><div class="kpi-label">Endettement</div><div class="kpi-val" style="color:${color(calc.endBrut, 0, 35)}">${PCT(calc.endBrut)}</div></div>
</div>

<div class="grid2">
  <div class="block">
    <div class="block-title">Acquisition</div>
    <div class="row"><span class="label">Prix d'achat</span><span class="val">${EUR(bien.prixAchat)}</span></div>
    <div class="row"><span class="label">Travaux intérieurs</span><span class="val">${EUR(bien.travaux)}</span></div>
    <div class="row"><span class="label">Mobilier</span><span class="val">${EUR(bien.mobilier)}</span></div>
    <div class="row"><span class="label">Frais de notaire</span><span class="val">${EUR(calc.fraisNotaire)}</span></div>
    <div class="row"><span class="label">Travaux copro</span><span class="val">${EUR(bien.travauxCopro)}</span></div>
    <div class="row"><span class="label">Apport</span><span class="val">${EUR(bien.apport)}</span></div>
    <div class="row"><span class="label" style="font-weight:700;color:#1a1a2e">Total opération</span><span class="val" style="color:#5B8DEF">${EUR(calc.totalOp)}</span></div>
  </div>
  <div class="block">
    <div class="block-title">Revenus & Cashflow</div>
    <div class="row"><span class="label">${bien.nbUnites} ${bien.typeLocation === "colocation" ? "chambres" : "unités"} × ${EUR(bien.loyerUnite)}</span><span class="val">${EUR(bien.nbUnites * bien.loyerUnite)}/mois</span></div>
    <div class="row"><span class="label">Parking</span><span class="val">${EUR(bien.loyerParking)}/mois</span></div>
    <div class="row"><span class="label">Vacance (${bien.tauxVacance}%)</span><span class="val" style="color:#F0A732">-${EUR(calc.recettesBrutes * bien.tauxVacance / (100 - bien.tauxVacance))}/mois</span></div>
    <div class="row"><span class="label">Charges totales</span><span class="val" style="color:#F0A732">-${EUR(calc.totalChargesMois)}/mois</span></div>
    <div class="row"><span class="label">Mensualité crédit</span><span class="val" style="color:#EF5757">-${EUR(calc.mensTotal)}/mois</span></div>
    <div class="row"><span class="label" style="font-weight:700;color:#1a1a2e">Cashflow net</span><span class="val" style="color:${cfC}">${sign(calc.cashflow)}${EUR(calc.cashflow)}/mois</span></div>
  </div>
  <div class="block">
    <div class="block-title">Charges Annuelles</div>
    <div class="row"><span class="label">Taxe foncière</span><span class="val">${EUR(bien.taxeFonciere)}</span></div>
    <div class="row"><span class="label">Charges copro</span><span class="val">${EUR(bien.chargesCopro)}</span></div>
    <div class="row"><span class="label">Assurance PNO</span><span class="val">${EUR(bien.assurancePNO)}</span></div>
    <div class="row"><span class="label">CFE</span><span class="val">${EUR(bien.cfe)}</span></div>
    <div class="row"><span class="label">Provisions travaux</span><span class="val">${EUR(bien.provisions)}</span></div>
    <div class="row"><span class="label" style="font-weight:700;color:#1a1a2e">Total / mois</span><span class="val" style="color:#F0A732">${EUR(calc.totalChargesMois)}</span></div>
  </div>
  <div class="block">
    <div class="block-title">Marché & Bien</div>
    <div class="row"><span class="label">Surface</span><span class="val">${bien.surface} m²</span></div>
    <div class="row"><span class="label">Prix / m² payé</span><span class="val">${Math.round(calc.prixM2Achat)} €/m²</span></div>
    <div class="row"><span class="label">Prix marché rénové</span><span class="val">${bien.prixMarche} €/m²</span></div>
    <div class="row"><span class="label">Valeur marché rénovée</span><span class="val">${EUR(calc.valeurRenove)}</span></div>
    <div class="row"><span class="label">Écart vs marché</span><span class="val" style="color:${calc.ecartMarche < 0 ? "#26C987" : "#EF5757"}">${sign(-calc.ecartMarche)}${Math.abs(calc.ecartMarche).toFixed(1)}%</span></div>
    <div class="row"><span class="label">DPE</span><span class="val"><span class="dpe-badge">${bien.dpe}</span></span></div>
  </div>
</div>

<div class="block">
  <div class="block-title">Grille de Filtrage — 8 Critères</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px">
    ${[
      { ok: calc.cashflow >= 0, warn: calc.cashflow >= -200, label: "Cashflow positif", val: `${sign(calc.cashflow)}${EUR(calc.cashflow)}/mois` },
      { ok: calc.endBrut <= 35, warn: calc.endBrut <= 40, label: "Endettement ≤ 35%", val: PCT(calc.endBrut) },
      { ok: calc.rendBrut >= 6, warn: calc.rendBrut >= 4, label: "Rendement brut ≥ 6%", val: PCT(calc.rendBrut) },
      { ok: calc.rendNet >= 4, warn: calc.rendNet >= 2, label: "Rendement net ≥ 4%", val: PCT(calc.rendNet) },
      { ok: calc.cashflowM1 >= 0, warn: calc.cashflowM1 >= -300, label: "1 unité vide absorbable", val: `${sign(calc.cashflowM1)}${EUR(calc.cashflowM1)}/mois` },
      { ok: !DPE_ALERT[bien.dpe], warn: bien.dpe === "D", label: `DPE ${bien.dpe} — Conformité`, val: !DPE_ALERT[bien.dpe] ? "Conforme" : "⚠ Travaux" },
      { ok: calc.ecartMarche <= 0, warn: calc.ecartMarche <= 5, label: "Prix sous le marché", val: `${sign(-calc.ecartMarche)}${Math.abs(calc.ecartMarche).toFixed(1)}%` },
      { ok: calc.endDiff <= 20, warn: calc.endDiff <= 30, label: "Endettement différentiel ≤ 20%", val: PCT(calc.endDiff) },
    ].map(({ ok, warn, label, val }) => `
      <div class="chip ${ok ? "chip-ok" : warn ? "chip-warn" : "chip-ko"}">
        <span>${ok ? "✓" : warn ? "⚠" : "✗"} ${label}</span>
        <span style="font-weight:800;color:${ok ? "#26C987" : warn ? "#F0A732" : "#EF5757"}">${val}</span>
      </div>`).join("")}
  </div>
</div>

<div class="block" style="margin-top:12px">
  <div class="block-title">Vision Patrimoniale — 10 ans</div>
  <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px">
    <div class="kpi"><div class="kpi-label">Valeur estimée (+2%/an)</div><div class="kpi-val" style="color:#5B8DEF">${EUR(calc.val10)}</div></div>
    <div class="kpi"><div class="kpi-label">Cashflow cumulé</div><div class="kpi-val" style="color:${calc.cfCumul10 >= 0 ? "#26C987" : "#F0A732"}">${sign(calc.cfCumul10)}${EUR(calc.cfCumul10)}</div></div>
    <div class="kpi"><div class="kpi-label">Patrimoine net estimé</div><div class="kpi-val" style="color:#26C987">${EUR(calc.patrimoineNet10)}</div></div>
  </div>
</div>

${bien.notes ? `<div class="notes"><strong>Notes :</strong> ${bien.notes.replace(/\n/g, "<br>")}</div>` : ""}

<div class="footer">
  Simulation indicative — ne constitue pas un conseil en investissement.<br>
  Consultez un CGP, notaire et expert-comptable avant toute décision. • Stratégie Holding SCI IS
</div>
</body>
</html>`;

  const win = window.open("", "_blank");
  win.document.write(html);
  win.document.close();
  setTimeout(() => win.print(), 500);
}

// ─── Onglets ──────────────────────────────────────────────────────────────────
const TABS = [
  { id: "acq", label: "🏠 Acquisition" },
  { id: "loc", label: "💶 Locatif" },
  { id: "charges", label: "📋 Charges" },
  { id: "marche", label: "📊 Marché" },
  { id: "offre", label: "🤝 Offre" },
  { id: "resultats", label: "✅ Résultats" },
  { id: "portefeuille", label: "🏦 Portefeuille" },
];

// ─── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [biens, setBiens] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [{ ...DEFAULT_BIEN, id: 1, nom: "Bien n°1 — Nantes Viarme" }];
  });
  const [activeBienId, setActiveBienId] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return saved?.[0]?.id || 1;
    } catch { return 1; }
  });
  const [tab, setTab] = useState("acq");
  const [nextId, setNextId] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return saved ? Math.max(...saved.map((b) => b.id)) + 1 : 2;
    } catch { return 2; }
  });
  const [saveStatus, setSaveStatus] = useState("saved");

  // Sauvegarde automatique
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(biens));
      setSaveStatus("saved");
    } catch {
      setSaveStatus("error");
    }
  }, [biens]);

  const bien = biens.find((b) => b.id === activeBienId);
  const calc = useMemo(() => bien ? computeBien(bien) : null, [bien]);

  const update = useCallback((field, value) => {
    setSaveStatus("saving");
    setBiens((prev) => prev.map((b) => b.id === activeBienId ? { ...b, [field]: value } : b));
  }, [activeBienId]);

  const addBien = () => {
    const newBien = { ...DEFAULT_BIEN, id: nextId, nom: `Bien n°${nextId}` };
    setBiens((prev) => [...prev, newBien]);
    setActiveBienId(nextId);
    setNextId((n) => n + 1);
    setTab("acq");
  };

  const deleteBien = (id) => {
    if (biens.length === 1) return;
    const remaining = biens.filter((b) => b.id !== id);
    setBiens(remaining);
    setActiveBienId(remaining[0].id);
  };

  const duplicateBien = (id) => {
    const src = biens.find((b) => b.id === id);
    if (!src) return;
    const newBien = { ...src, id: nextId, nom: `${src.nom} (copie)` };
    setBiens((prev) => [...prev, newBien]);
    setActiveBienId(nextId);
    setNextId((n) => n + 1);
  };

  if (!bien || !calc) return null;

  const cfColor = calc.cashflow > 300 ? C.success : calc.cashflow > 0 ? C.accentLight : calc.cashflow > -300 ? C.warning : C.danger;
  const endColor = calc.endBrut < 25 ? C.success : calc.endBrut < 35 ? C.warning : C.danger;
  const globalOk = calc.cashflow >= 0 && calc.endBrut <= 35;
  const globalWarn = calc.cashflow > -300 && calc.endBrut <= 40;

  return (
    <div style={{ fontFamily: "'Inter', -apple-system, sans-serif", background: C.bg, minHeight: "100vh", color: C.text, paddingBottom: 60 }}>

      {/* Header */}
      <div style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, padding: "12px 16px", position: "sticky", top: 0, zIndex: 20 }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800 }}>🏠 Analyseur Investissement Locatif</div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 2 }}>
                <div style={{ fontSize: 10, color: C.muted }}>Holding SCI IS — 3 biens / 5 ans</div>
                <div style={{ fontSize: 9, color: saveStatus === "saved" ? C.success : saveStatus === "saving" ? C.warning : C.danger, fontWeight: 700 }}>
                  {saveStatus === "saved" ? "✓ Sauvegardé" : saveStatus === "saving" ? "⟳ Sauvegarde..." : "✗ Erreur"}
                </div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button onClick={() => exportPDF(bien, calc)}
                style={{ padding: "6px 12px", fontSize: 11, fontWeight: 700, borderRadius: 7, border: `1px solid ${C.border}`, background: C.card, color: C.text, cursor: "pointer", fontFamily: "inherit" }}>
                📄 Export PDF
              </button>
              <ScoreCircle score={calc.score} />
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ background: cfColor + "22", border: `1px solid ${cfColor}`, borderRadius: 7, padding: "5px 10px", fontSize: 12, fontWeight: 800, color: cfColor }}>
                  {sign(calc.cashflow)}{EUR(calc.cashflow)}/mois
                </div>
                <div style={{ background: globalOk ? C.successSoft : globalWarn ? C.warningSoft : C.dangerSoft, border: `1px solid ${globalOk ? C.success : globalWarn ? C.warning : C.danger}`, borderRadius: 7, padding: "4px 10px", fontSize: 10, fontWeight: 700, color: globalOk ? C.success : globalWarn ? C.warning : C.danger, textAlign: "center" }}>
                  {globalOk ? "✓ Éligible" : globalWarn ? "⚠ À optimiser" : "✗ Hors critères"}
                </div>
              </div>
            </div>
          </div>

          {/* Sélecteur biens */}
          <div style={{ display: "flex", gap: 5, marginBottom: 9, overflowX: "auto" }}>
            {biens.map((b) => {
              const c = computeBien(b);
              const isActive = activeBienId === b.id;
              return (
                <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 4, flexShrink: 0, padding: "4px 8px", borderRadius: 6, border: `1px solid ${isActive ? C.accent : C.border}`, background: isActive ? C.accentSoft : "transparent", cursor: "pointer" }}
                  onClick={() => setActiveBienId(b.id)}>
                  <span style={{ fontSize: 10, fontWeight: 900, color: scoreColor(c.score) }}>{c.score}/10</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: isActive ? C.accent : C.muted }}>{b.nom}</span>
                  <span onClick={(e) => { e.stopPropagation(); duplicateBien(b.id); }} title="Dupliquer" style={{ fontSize: 10, color: C.muted, cursor: "pointer", opacity: 0.6 }}>⧉</span>
                  {biens.length > 1 && (
                    <span onClick={(e) => { e.stopPropagation(); deleteBien(b.id); }} title="Supprimer" style={{ fontSize: 11, color: C.danger, cursor: "pointer", opacity: 0.7 }}>×</span>
                  )}
                </div>
              );
            })}
            <button onClick={addBien}
              style={{ flexShrink: 0, padding: "4px 10px", fontSize: 10, fontWeight: 700, borderRadius: 6, border: `1px dashed ${C.border}`, background: "transparent", color: C.muted, cursor: "pointer", fontFamily: "inherit" }}>
              + Ajouter
            </button>
          </div>

          {/* Tabs */}
          <div style={{ display: "flex", gap: 3, overflowX: "auto" }}>
            {TABS.map((t) => (
              <button key={t.id} onClick={() => setTab(t.id)}
                style={{ flexShrink: 0, padding: "5px 8px", fontSize: 9, fontWeight: 700, borderRadius: 6, border: `1px solid ${tab === t.id ? C.accent : C.border}`, background: tab === t.id ? C.accentSoft : "transparent", color: tab === t.id ? C.accent : C.muted, cursor: "pointer", fontFamily: "inherit" }}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 900, margin: "0 auto", padding: "14px 16px" }}>

        {/* Nom + adresse */}
        <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10, marginBottom: 12 }}>
          <TextInput lbl="Nom du bien" value={bien.nom} onChange={(v) => update("nom", v)} />
          <TextInput lbl="Adresse" value={bien.adresse} onChange={(v) => update("adresse", v)} placeholder="Rue..." />
          <TextInput lbl="Ville" value={bien.ville} onChange={(v) => update("ville", v)} placeholder="Ville" />
        </div>

        {/* ── ACQUISITION ── */}
        {tab === "acq" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div>
              <Block title="Prix & Financement">
                <NumInput lbl="Prix d'achat affiché" value={bien.prixAchat} onChange={(v) => update("prixAchat", v)} step={5000} />
                <NumInput lbl="Apport personnel" value={bien.apport} onChange={(v) => update("apport", v)} step={5000} />
                <NumInput lbl="Travaux copropriété (quote-part)" value={bien.travauxCopro} onChange={(v) => update("travauxCopro", v)} step={1000} info="Levier de négo" />
                <NumInput lbl="Parking séparé" value={bien.parkingPrix} onChange={(v) => update("parkingPrix", v)} step={1000} />
              </Block>
              <Block title="Travaux & Équipement">
                <NumInput lbl="Travaux intérieurs" value={bien.travaux} onChange={(v) => update("travaux", v)} step={5000} />
                <NumInput lbl="Mobilier & équipement" value={bien.mobilier} onChange={(v) => update("mobilier", v)} step={1000} />
              </Block>
            </div>
            <div>
              <Block title="Crédit">
                <NumInput lbl="Durée" value={bien.duree} onChange={(v) => update("duree", v)} step={1} min={5} suffix="ans" />
                <NumInput lbl="Taux d'intérêt" value={bien.tauxInteret} onChange={(v) => update("tauxInteret", v)} step={0.05} suffix="%" />
                <NumInput lbl="Taux assurance" value={bien.tauxAss} onChange={(v) => update("tauxAss", v)} step={0.01} suffix="%" info="0.10-0.15% délégation" />
              </Block>
              <Block title="Profil Emprunteur">
                <NumInput lbl="Revenus nets mensuels" value={bien.revenus} onChange={(v) => update("revenus", v)} step={500} />
                <NumInput lbl="Autres mensualités en cours" value={bien.autresMens} onChange={(v) => update("autresMens", v)} step={100} />
              </Block>
              <Block title="Budget Total">
                <Row lbl="Prix d'achat" val={EUR(bien.prixAchat)} />
                <Row lbl="Travaux" val={EUR(bien.travaux)} />
                <Row lbl="Mobilier" val={EUR(bien.mobilier)} />
                <Row lbl="Frais de notaire (~8%)" val={EUR(calc.fraisNotaire)} />
                <Row lbl="Travaux copro" val={EUR(bien.travauxCopro)} />
                <Row lbl="Parking" val={EUR(bien.parkingPrix)} />
                <Row lbl="Total opération" val={EUR(calc.totalOp)} bold />
                <Row lbl="Crédit" val={EUR(calc.credit)} bold />
                <Row lbl={`Mensualité ${bien.duree} ans`} val={EUR(calc.mensTotal)} bold color={C.warning} border={false} />
              </Block>
            </div>
          </div>
        )}

        {/* ── LOCATIF ── */}
        {tab === "loc" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div>
              <Block title="Stratégie Locative">
                <SelectRow lbl="Type" value={bien.typeLocation} onChange={(v) => update("typeLocation", v)}
                  options={[{ val: "colocation", label: "Colocation" }, { val: "saisonnier", label: "Saisonnier" }, { val: "longue", label: "Longue durée" }]} />
                <NumInput lbl={bien.typeLocation === "colocation" ? "Nombre de chambres" : "Nombre d'unités"} value={bien.nbUnites} onChange={(v) => update("nbUnites", v)} step={1} min={1} suffix="" />
                <NumInput lbl={bien.typeLocation === "saisonnier" ? "Loyer / semaine" : "Loyer / chambre"} value={bien.loyerUnite} onChange={(v) => update("loyerUnite", v)} step={10} />
                <NumInput lbl="Loyer parking" value={bien.loyerParking} onChange={(v) => update("loyerParking", v)} step={10} />
                <NumInput lbl={bien.typeLocation === "saisonnier" ? "Semaines vacantes" : "Taux de vacance"} value={bien.tauxVacance} onChange={(v) => update("tauxVacance", v)} step={1} suffix={bien.typeLocation === "saisonnier" ? "sem." : "%"} />
              </Block>
              <Block title="Gestion">
                <Toggle lbl="Gestion par agence" value={bien.gestionAgence} onChange={(v) => update("gestionAgence", v)} />
                {bien.gestionAgence && <NumInput lbl="Commission agence" value={bien.tauxGestion} onChange={(v) => update("tauxGestion", v)} step={0.5} suffix="%" />}
                <Toggle lbl="GLI — Loyers impayés" value={bien.avecGLI} onChange={(v) => update("avecGLI", v)} />
                {bien.avecGLI && <NumInput lbl="Taux GLI" value={bien.tauxGLI} onChange={(v) => update("tauxGLI", v)} step={0.1} suffix="%" />}
              </Block>
            </div>
            <div>
              <Block title="Simulation Revenus">
                <Row lbl="Recettes brutes / mois" val={EUR(calc.recettesBrutes)} bold />
                <Row lbl={`Vacance (${bien.tauxVacance}%)`} val={`-${EUR(calc.recettesBrutes * bien.tauxVacance / (100 - bien.tauxVacance))}`} color={C.warning} />
                {bien.gestionAgence && <Row lbl={`Gestion (${bien.tauxGestion}%)`} val={`-${EUR(calc.fraisGestion)}`} color={C.warning} />}
                {bien.avecGLI && <Row lbl={`GLI (${bien.tauxGLI}%)`} val={`-${EUR(calc.gliMensuel)}`} color={C.warning} />}
                <Row lbl="Charges fixes / mois" val={`-${EUR(calc.chargesFixesMois)}`} color={C.warning} />
                <Row lbl="Recettes nettes / mois" val={EUR(calc.recettesNettes)} bold color={C.accentLight} />
                <div style={{ height: 6 }} />
                <Row lbl="Mensualité crédit" val={`-${EUR(calc.mensTotal)}`} color={C.danger} bold />
                <Row lbl="Cashflow / mois" val={`${sign(calc.cashflow)}${EUR(calc.cashflow)}`} bold color={cfColor} border={false} />
              </Block>
              <Block title="Scénarios Vacance">
                {[
                  { label: "100% loué", cf: calc.cashflow },
                  { label: `1 ${bien.typeLocation === "colocation" ? "chambre" : "unité"} vide`, cf: calc.cashflowM1 },
                  { label: "50% loué", cf: calc.recettesBrutes * 0.5 - calc.totalChargesMois - calc.mensTotal },
                ].map(({ label: l, cf }) => (
                  <div key={l} style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: C.surface, borderRadius: 7, marginBottom: 6 }}>
                    <span style={{ fontSize: 12, color: C.muted }}>{l}</span>
                    <span style={{ fontSize: 13, fontWeight: 800, color: cf >= 0 ? C.success : cf > -400 ? C.warning : C.danger }}>{sign(cf)}{EUR(cf)}/mois</span>
                  </div>
                ))}
              </Block>
            </div>
          </div>
        )}

        {/* ── CHARGES ── */}
        {tab === "charges" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div>
              <Block title="Fiscalité & Taxes">
                <NumInput lbl="Taxe foncière" value={bien.taxeFonciere} onChange={(v) => update("taxeFonciere", v)} step={100} info="/an" />
                <NumInput lbl="CFE" value={bien.cfe} onChange={(v) => update("cfe", v)} step={50} info="/an" />
              </Block>
              <Block title="Copropriété">
                <NumInput lbl="Charges copro courantes" value={bien.chargesCopro} onChange={(v) => update("chargesCopro", v)} step={100} info="/an" />
                <NumInput lbl="Provision travaux futurs" value={bien.provisions} onChange={(v) => update("provisions", v)} step={100} info="/an" />
              </Block>
              <Block title="Assurances">
                <NumInput lbl="Assurance PNO" value={bien.assurancePNO} onChange={(v) => update("assurancePNO", v)} step={50} info="/an" />
                <Toggle lbl="GLI — Loyers impayés" value={bien.avecGLI} onChange={(v) => update("avecGLI", v)} />
                {bien.avecGLI && <NumInput lbl="Taux GLI" value={bien.tauxGLI} onChange={(v) => update("tauxGLI", v)} step={0.1} suffix="%" />}
              </Block>
              <Block title="Divers">
                <NumInput lbl="Internet / charges communes" value={bien.internet} onChange={(v) => update("internet", v)} step={100} info="/an" />
              </Block>
            </div>
            <div>
              <Block title="Récapitulatif Charges">
                <Row lbl="Taxe foncière" val={EUR(bien.taxeFonciere)} />
                <Row lbl="CFE" val={EUR(bien.cfe)} />
                <Row lbl="Charges copro courantes" val={EUR(bien.chargesCopro)} />
                <Row lbl="Provisions travaux" val={EUR(bien.provisions)} />
                <Row lbl="Assurance PNO" val={EUR(bien.assurancePNO)} />
                {bien.avecGLI && <Row lbl={`GLI (${bien.tauxGLI}%)`} val={EUR(calc.gliMensuel * 12)} />}
                {bien.gestionAgence && <Row lbl={`Gestion agence (${bien.tauxGestion}%)`} val={EUR(calc.fraisGestion * 12)} />}
                <Row lbl="Divers" val={EUR(bien.internet)} />
                <Row lbl="Total / an" val={EUR(calc.totalChargesMois * 12)} bold />
                <Row lbl="Total / mois" val={EUR(calc.totalChargesMois)} bold color={C.warning} border={false} />
              </Block>
              <Block title="Impact Cashflow">
                <Row lbl="Recettes brutes" val={EUR(calc.recettesBrutes)} />
                <Row lbl="- Charges" val={`-${EUR(calc.totalChargesMois)}`} color={C.warning} />
                <Row lbl="- Mensualité" val={`-${EUR(calc.mensTotal)}`} color={C.danger} />
                <Row lbl="= Cashflow net" val={`${sign(calc.cashflow)}${EUR(calc.cashflow)}`} bold color={cfColor} border={false} />
              </Block>
              <div style={{ background: C.accentSoft, border: `1px solid ${C.accent}33`, borderRadius: 10, padding: "12px 14px", fontSize: 11, color: C.muted, lineHeight: 1.6 }}>
                💡 En SCI IS, toutes ces charges sont déductibles du résultat fiscal. Combinées à l'amortissement du bien et des travaux, elles peuvent ramener l'IS à zéro pendant 5 à 10 ans.
              </div>
            </div>
          </div>
        )}

        {/* ── MARCHÉ ── */}
        {tab === "marche" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div>
              <Block title="Caractéristiques du Bien">
                <NumInput lbl="Surface (m²)" value={bien.surface} onChange={(v) => update("surface", v)} step={1} suffix="m²" />
                <NumInput lbl="Année de construction" value={bien.anneeConstruction} onChange={(v) => update("anneeConstruction", v)} step={1} suffix="" />
                <div style={{ marginBottom: 12 }}>
                  <Lbl t="DPE" />
                  <div style={{ display: "flex", gap: 4 }}>
                    {["A", "B", "C", "D", "E", "F", "G"].map((d) => (
                      <button key={d} onClick={() => update("dpe", d)}
                        style={{ flex: 1, padding: "7px 2px", fontSize: 12, fontWeight: 800, borderRadius: 6, border: `2px solid ${bien.dpe === d ? DPE_COLORS[d] : C.border}`, background: bien.dpe === d ? DPE_COLORS[d] + "33" : C.surface, color: bien.dpe === d ? DPE_COLORS[d] : C.muted, cursor: "pointer", fontFamily: "inherit" }}>
                        {d}
                      </button>
                    ))}
                  </div>
                  {DPE_ALERT[bien.dpe] && (
                    <div style={{ marginTop: 8, background: C.dangerSoft, border: `1px solid ${C.danger}44`, borderRadius: 7, padding: "8px 10px", fontSize: 11, color: C.danger }}>
                      ⚠ DPE {bien.dpe} — Risque de restriction locative 2025-2028. Travaux énergétiques requis.
                    </div>
                  )}
                </div>
                <NumInput lbl="Prix marché au m² (rénové)" value={bien.prixMarche} onChange={(v) => update("prixMarche", v)} step={100} info="MeilleursAgents / SeLoger" />
              </Block>
              <Block title="Notes & Observations">
                <TextArea lbl="Notes libres" value={bien.notes} onChange={(v) => update("notes", v)} />
              </Block>
            </div>
            <div>
              <Block title="Analyse vs Marché">
                <Row lbl="Prix d'achat" val={EUR(bien.prixAchat)} />
                <Row lbl="Prix / m² payé" val={`${Math.round(calc.prixM2Achat)} €/m²`} />
                <Row lbl="Valeur marché rénovée" val={EUR(calc.valeurRenove)} />
                <Row lbl="Valeur marché état actuel" val={EUR(calc.valeurActuelle)} />
                <Row lbl="Écart vs marché" val={`${sign(-calc.ecartMarche)}${Math.abs(calc.ecartMarche).toFixed(1)}%`}
                  bold color={calc.ecartMarche < 0 ? C.success : calc.ecartMarche < 5 ? C.warning : C.danger} />
                <Row lbl="Plus-value travaux estimée" val={EUR(calc.valeurRenove - bien.prixAchat - bien.travaux)} bold color={C.success} border={false} />
              </Block>
              <Block title="Vision Patrimoniale — 10 ans">
                <Row lbl="Valeur estimée (+2%/an)" val={EUR(calc.val10)} color={C.accentLight} />
                <Row lbl="Cashflow cumulé" val={`${sign(calc.cfCumul10)}${EUR(calc.cfCumul10)}`} color={calc.cfCumul10 >= 0 ? C.success : C.warning} />
                <Row lbl="Patrimoine net estimé" val={EUR(calc.patrimoineNet10)} bold color={C.success} border={false} />
                <div style={{ marginTop: 8, fontSize: 10, color: C.muted, fontStyle: "italic" }}>* +2%/an indicatif</div>
              </Block>
              <Block title={`Bien de ${2026 - bien.anneeConstruction} ans — Alertes`}>
                {[
                  { label: "Toiture / ravalement", alert: (2026 - bien.anneeConstruction) > 30 },
                  { label: "Électricité", alert: (2026 - bien.anneeConstruction) > 40 },
                  { label: "Plomberie", alert: (2026 - bien.anneeConstruction) > 50 },
                ].map(({ label: l, alert }) => (
                  <div key={l} style={{ display: "flex", justifyContent: "space-between", padding: "6px 10px", background: alert ? C.warningSoft : C.successSoft, borderRadius: 7, border: `1px solid ${alert ? C.warning : C.success}33`, marginBottom: 5 }}>
                    <span style={{ fontSize: 11, color: C.text }}>{l}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: alert ? C.warning : C.success }}>{alert ? "⚠ À surveiller" : "✓ OK"}</span>
                  </div>
                ))}
              </Block>
            </div>
          </div>
        )}

        {/* ── OFFRE ── */}
        {tab === "offre" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div>
              <Block title="Paramètres de l'Offre">
                <NumInput lbl="Prix affiché" value={bien.prixAchat} onChange={(v) => update("prixAchat", v)} step={5000} />
                <NumInput lbl="Travaux copro (quote-part)" value={bien.travauxCopro} onChange={(v) => update("travauxCopro", v)} step={1000} info="Levier de négociation" />
                <NumInput lbl="Prix marché / m² rénové" value={bien.prixMarche} onChange={(v) => update("prixMarche", v)} step={100} />
                <NumInput lbl="Surface (m²)" value={bien.surface} onChange={(v) => update("surface", v)} step={1} suffix="m²" />
                <NumInput lbl="Travaux intérieurs" value={bien.travaux} onChange={(v) => update("travaux", v)} step={5000} />
                <NumInput lbl="Mobilier" value={bien.mobilier} onChange={(v) => update("mobilier", v)} step={1000} />
              </Block>
              <Block title="Délégation Assurance" color={C.success}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
                  {[{ label: "Banque (0.36%)", taux: 0.36 }, { label: "Délégation (0.12%)", taux: 0.12 }].map(({ label: l, taux }) => {
                    const { total } = calcMens(calc.credit, bien.tauxInteret, taux, bien.duree);
                    return (
                      <div key={l} onClick={() => update("tauxAss", taux)}
                        style={{ background: C.surface, borderRadius: 8, padding: "10px 12px", border: `1px solid ${bien.tauxAss === taux ? C.success : C.border}`, cursor: "pointer" }}>
                        <div style={{ fontSize: 10, color: C.muted, marginBottom: 4 }}>{l}</div>
                        <div style={{ fontSize: 15, fontWeight: 800, color: bien.tauxAss === taux ? C.success : C.text }}>{EUR(total)}/mois</div>
                      </div>
                    );
                  })}
                </div>
                <div style={{ fontSize: 11, color: C.success, fontWeight: 700 }}>
                  Économie : {EUR(calcMens(calc.credit, bien.tauxInteret, 0.36, bien.duree).total - calcMens(calc.credit, bien.tauxInteret, 0.12, bien.duree).total)}/mois
                </div>
              </Block>
            </div>
            <div>
              <Block title="Simulation d'Offre" color={C.warning}>
                <div style={{ background: C.surface, borderRadius: 10, padding: 12, marginBottom: 12 }}>
                  <Row lbl="Valeur marché rénovée" val={EUR(calc.valeurRenove)} />
                  <Row lbl="- Travaux intérieurs" val={`-${EUR(bien.travaux)}`} color={C.warning} />
                  <Row lbl="- Mobilier" val={`-${EUR(bien.mobilier)}`} color={C.warning} />
                  <Row lbl="- Frais de notaire" val={`-${EUR(calc.fraisNotaire)}`} color={C.warning} />
                  <Row lbl="- Marge investisseur (10%)" val={`-${EUR(calc.valeurRenove * 0.1)}`} color={C.warning} />
                  <Row lbl="= Prix d'achat justifié" val={EUR(calc.prixOffreJustifie)} bold color={C.accentLight} />
                  <Row lbl="- Travaux copro" val={`-${EUR(bien.travauxCopro)}`} color={C.danger} />
                  <Row lbl="= Offre finale" val={EUR(calc.prixOffreCopro)} bold color={C.success} border={false} />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
                  {[
                    { label: "Prix affiché", val: bien.prixAchat, color: C.text },
                    { label: "Offre justifiée", val: calc.prixOffreCopro, color: C.success },
                    { label: "Net vendeur", val: calc.netVendeur, color: C.accentLight },
                    { label: "Négociation", val: bien.prixAchat - calc.prixOffreCopro, color: C.warning },
                  ].map(({ label: l, val, color }) => (
                    <div key={l} style={{ background: C.surface, borderRadius: 8, padding: "10px 12px" }}>
                      <div style={{ fontSize: 10, color: C.muted, marginBottom: 3 }}>{l}</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color }}>{EUR(val)}</div>
                    </div>
                  ))}
                </div>
                <div style={{ background: C.warningSoft, border: `1px solid ${C.warning}44`, borderRadius: 8, padding: "10px 12px", fontSize: 11, color: C.warning, lineHeight: 1.6 }}>
                  📋 <em>« Sur la base du marché à {EUR(bien.prixMarche)}/m², d'une rénovation à {EUR(bien.travaux)} et de travaux copro à {EUR(bien.travauxCopro)}, notre offre est de {EUR(calc.prixOffreCopro)}. »</em>
                </div>
              </Block>
              <Block title="Leviers Cashflow Positif" color={C.success}>
                {[
                  { label: `Offre à ${EUR(calc.prixOffreCopro)} vs affiché`, gain: Math.max(0, (bien.prixAchat - calc.prixOffreCopro) * bien.tauxInteret / 100 / 12) },
                  { label: "Délégation assurance", gain: Math.max(0, calcMens(calc.credit, bien.tauxInteret, 0.36, bien.duree).total - calcMens(calc.credit, bien.tauxInteret, 0.12, bien.duree).total) },
                  { label: "Durée 30 ans vs 25 ans", gain: Math.max(0, calc.mensTotal - calcMens(calc.credit, bien.tauxInteret, bien.tauxAss, 30).total) },
                  { label: `Loyer +30€ × ${bien.nbUnites} chambres`, gain: bien.nbUnites * 30 * (1 - bien.tauxVacance / 100) },
                ].map(({ label: l, gain }) => (
                  <div key={l} style={{ display: "flex", justifyContent: "space-between", padding: "7px 10px", background: C.surface, borderRadius: 7, marginBottom: 5 }}>
                    <span style={{ fontSize: 11, color: C.text }}>{l}</span>
                    <span style={{ fontSize: 11, fontWeight: 800, color: C.success }}>+{EUR(gain)}/mois</span>
                  </div>
                ))}
              </Block>
            </div>
          </div>
        )}

        {/* ── RÉSULTATS ── */}
        {tab === "resultats" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 16, background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: "14px 18px", marginBottom: 14 }}>
              <ScoreCircle score={calc.score} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 20, fontWeight: 900, color: scoreColor(calc.score) }}>{calc.score >= 7 ? "Excellent" : calc.score >= 5 ? "Correct" : "À retravailler"}</div>
                <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>{bien.nom}</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div style={{ fontSize: 22, fontWeight: 900, color: cfColor }}>{sign(calc.cashflow)}{EUR(calc.cashflow)}/mois</div>
                <div style={{ fontSize: 10, color: C.muted }}>Cashflow mensuel net</div>
              </div>
              <button onClick={() => exportPDF(bien, calc)}
                style={{ padding: "8px 14px", fontSize: 11, fontWeight: 700, borderRadius: 8, border: `1px solid ${C.border}`, background: C.surface, color: C.text, cursor: "pointer", fontFamily: "inherit" }}>
                📄 Export PDF
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10, marginBottom: 12 }}>
              <KPI lbl="Cashflow mensuel" val={`${sign(calc.cashflow)}${EUR(calc.cashflow)}`} color={cfColor} sub="Toutes unités louées" big />
              <KPI lbl="1 chambre vide" val={`${sign(calc.cashflowM1)}${EUR(calc.cashflowM1)}`} color={calc.cashflowM1 >= 0 ? C.success : C.warning} sub="Scénario vacance" big />
              <KPI lbl="Endettement brut" val={PCT(calc.endBrut)} color={endColor} sub={`Différentiel : ${PCT(calc.endDiff)}`} />
              <KPI lbl="Mensualité" val={EUR(calc.mensTotal)} sub={`Crédit ${EUR(calc.mensCredit)} + Ass. ${EUR(calc.mensAss)}`} />
              <KPI lbl="Rendement brut" val={PCT(calc.rendBrut)} color={C.accent} sub={`Net : ${PCT(calc.rendNet)}`} />
              <KPI lbl="Total opération" val={EUR(calc.totalOp)} sub={`Crédit : ${EUR(calc.credit)}`} />
            </div>

            <Block title="Grille de Filtrage — 8 Critères" color={C.success}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 7 }}>
                <Chip ok={calc.cashflow >= 0} warn={calc.cashflow >= -200} label="Cashflow positif" val={`${sign(calc.cashflow)}${EUR(calc.cashflow)}/mois`} />
                <Chip ok={calc.endBrut <= 35} warn={calc.endBrut <= 40} label="Endettement ≤ 35%" val={PCT(calc.endBrut)} />
                <Chip ok={calc.rendBrut >= 6} warn={calc.rendBrut >= 4} label="Rendement brut ≥ 6%" val={PCT(calc.rendBrut)} />
                <Chip ok={calc.rendNet >= 4} warn={calc.rendNet >= 2} label="Rendement net ≥ 4%" val={PCT(calc.rendNet)} />
                <Chip ok={calc.cashflowM1 >= 0} warn={calc.cashflowM1 >= -300} label="1 chambre vide absorbable" val={`${sign(calc.cashflowM1)}${EUR(calc.cashflowM1)}/mois`} />
                <Chip ok={!DPE_ALERT[bien.dpe]} warn={bien.dpe === "D"} label={`DPE ${bien.dpe} — Conformité`} val={!DPE_ALERT[bien.dpe] ? "Conforme" : "⚠ Travaux requis"} />
                <Chip ok={calc.ecartMarche <= 0} warn={calc.ecartMarche <= 5} label="Prix sous le marché" val={`${sign(-calc.ecartMarche)}${Math.abs(calc.ecartMarche).toFixed(1)}%`} />
                <Chip ok={calc.endDiff <= 20} warn={calc.endDiff <= 30} label="Endettement différentiel ≤ 20%" val={PCT(calc.endDiff)} />
              </div>
            </Block>

            <Block title="Synthèse Financière">
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <Row lbl="Recettes brutes / mois" val={EUR(calc.recettesBrutes)} />
                  <Row lbl="- Charges / mois" val={`-${EUR(calc.totalChargesMois)}`} color={C.warning} />
                  <Row lbl="= Recettes nettes / mois" val={EUR(calc.recettesNettes)} bold />
                  <Row lbl="- Mensualité crédit" val={`-${EUR(calc.mensTotal)}`} color={C.danger} />
                  <Row lbl="= Cashflow / mois" val={`${sign(calc.cashflow)}${EUR(calc.cashflow)}`} bold color={cfColor} border={false} />
                </div>
                <div>
                  <Row lbl="Total opération" val={EUR(calc.totalOp)} />
                  <Row lbl="Apport" val={EUR(bien.apport)} />
                  <Row lbl="Crédit" val={EUR(calc.credit)} />
                  <Row lbl="Patrimoine net 10 ans" val={EUR(calc.patrimoineNet10)} bold color={C.success} />
                  <Row lbl="Cashflow cumulé 10 ans" val={`${sign(calc.cfCumul10)}${EUR(calc.cfCumul10)}`} bold color={calc.cfCumul10 >= 0 ? C.success : C.warning} border={false} />
                </div>
              </div>
            </Block>

            {bien.notes && (
              <div style={{ background: C.warningSoft, border: `1px solid ${C.warning}33`, borderRadius: 10, padding: "12px 14px", fontSize: 12, color: C.text, lineHeight: 1.6 }}>
                <strong style={{ color: C.warning }}>Notes :</strong> {bien.notes}
              </div>
            )}
          </div>
        )}

        {/* ── PORTEFEUILLE ── */}
        {tab === "portefeuille" && (
          <div>
            <Block title="Vue Consolidée — Tous les Biens" color={C.accentLight}>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                  <thead>
                    <tr>{["Bien", "Score", "Budget", "Crédit", "Mensualité", "Cashflow", "Rendement brut", "Endettement"].map((h) => (
                      <th key={h} style={{ padding: "7px 8px", textAlign: "left", fontSize: 9, color: C.muted, fontWeight: 700, borderBottom: `1px solid ${C.border}`, whiteSpace: "nowrap" }}>{h}</th>
                    ))}</tr>
                  </thead>
                  <tbody>
                    {biens.map((b) => {
                      const c = computeBien(b);
                      const cfC = c.cashflow > 0 ? C.success : c.cashflow > -300 ? C.warning : C.danger;
                      return (
                        <tr key={b.id} style={{ cursor: "pointer", background: activeBienId === b.id ? C.accentSoft : "transparent" }}
                          onClick={() => { setActiveBienId(b.id); setTab("resultats"); }}>
                          <td style={{ padding: "9px 8px", color: C.text, fontWeight: 600 }}>{b.nom}</td>
                          <td style={{ padding: "9px 8px", fontWeight: 900, color: scoreColor(c.score) }}>{c.score}/10</td>
                          <td style={{ padding: "9px 8px" }}>{EUR(c.totalOp)}</td>
                          <td style={{ padding: "9px 8px" }}>{EUR(c.credit)}</td>
                          <td style={{ padding: "9px 8px", color: C.warning, fontWeight: 700 }}>{EUR(c.mensTotal)}/mois</td>
                          <td style={{ padding: "9px 8px", color: cfC, fontWeight: 800 }}>{sign(c.cashflow)}{EUR(c.cashflow)}/mois</td>
                          <td style={{ padding: "9px 8px", color: C.accent }}>{PCT(c.rendBrut)}</td>
                          <td style={{ padding: "9px 8px", color: c.endBrut <= 35 ? C.success : C.danger }}>{PCT(c.endBrut)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Block>

            {(() => {
              const totalMens = biens.reduce((s, b) => s + computeBien(b).mensTotal, 0);
              const totalCF = biens.reduce((s, b) => s + computeBien(b).cashflow, 0);
              const totalOp = biens.reduce((s, b) => s + computeBien(b).totalOp, 0);
              const totalCredit = biens.reduce((s, b) => s + computeBien(b).credit, 0);
              const rev = biens[0]?.revenus || 10000;
              const autres = biens[0]?.autresMens || 0;
              const endC = ((totalMens + autres) / rev) * 100;
              const loyers70 = biens.reduce((s, b) => s + computeBien(b).recettesBrutes * 0.7, 0);
              const endDiffC = Math.max(0, (totalMens + autres - loyers70) / rev) * 100;
              const capaciteRP = rev * 0.35 - totalMens;
              return (
                <Block title="Consolidé Portefeuille" color={C.success}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10 }}>
                    <KPI lbl="Mensualités cumulées" val={EUR(totalMens)} sub={`${biens.length} bien(s)`} color={C.warning} />
                    <KPI lbl="Cashflow global" val={`${sign(totalCF)}${EUR(totalCF)}/mois`} color={totalCF >= 0 ? C.success : C.warning} />
                    <KPI lbl="Endettement consolidé" val={PCT(endC)} color={endC <= 35 ? C.success : C.danger} sub={`Différentiel : ${PCT(endDiffC)}`} />
                    <KPI lbl="Capacité résiduelle RP" val={EUR(capaciteRP)} sub="Mensualité dispo pour RP" color={capaciteRP > 1000 ? C.success : C.warning} />
                    <KPI lbl="Patrimoine brut" val={EUR(totalOp)} sub="Valeur acquisition + travaux" />
                    <KPI lbl="Encours crédit" val={EUR(totalCredit)} sub="Total emprunté" />
                  </div>
                  <div style={{ marginTop: 12, background: C.accentSoft, border: `1px solid ${C.accent}33`, borderRadius: 8, padding: "10px 14px", fontSize: 11, color: C.muted, lineHeight: 1.6 }}>
                    💡 Capacité résiduelle RP : <strong style={{ color: C.accentLight }}>{EUR(capaciteRP)}/mois</strong> → emprunt estimé <strong style={{ color: C.accentLight }}>{EUR(capaciteRP * 12 * 20)}</strong> sur 20 ans.
                  </div>
                </Block>
              );
            })()}
          </div>
        )}

        <div style={{ fontSize: 10, color: C.muted, fontStyle: "italic", textAlign: "center", marginTop: 14 }}>
          Simulation indicative — ne constitue pas un conseil en investissement. Consultez un CGP, notaire et expert-comptable.
        </div>
      </div>
    </div>
  );
}
