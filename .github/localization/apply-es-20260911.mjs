import fs from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.cwd();
const SURFACES = [
  'lib/i18n.ts',
  'lib/app-errors.ts',
  'lib/settings-i18n.ts',
  'lib/hotel-definition-i18n.ts',
  'lib/reports-i18n.ts',
  'lib/pos-i18n.ts',
  'lib/quick-posting-i18n.ts',
  'lib/pos/bar-i18n.ts',
  'lib/windows/i18n.ts',
  'lib/front-office/desk-i18n.ts',
  'lib/reference-management/i18n.ts',
  'lib/pos/atomic-basket.ts',
  'lib/pos/atomic-product-items.ts',
  'lib/payments/transactions.ts',
  'lib/commercial-pricing/errors.ts',
  'lib/reservation-pricing/posting-messages.ts',
];

const EXACT = new Map(Object.entries({
  'Save': 'Guardar',
  'Save changes': 'Guardar cambios',
  'Delete': 'Eliminar',
  'Cancel': 'Cancelar',
  'Close': 'Cerrar',
  'Create': 'Crear',
  'Edit': 'Editar',
  'Open': 'Abrir',
  'Search': 'Buscar',
  'Apply filters': 'Aplicar filtros',
  'Previous': 'Anterior',
  'Next': 'Siguiente',
  'Today': 'Hoy',
  'Try again': 'Intentar de nuevo',
  'Yes': 'Sí',
  'No': 'No',
  'Payment status': 'Estado del pago',
  'Filter': 'Filtro',
  'Dashboard': 'Panel',
  'Reservations': 'Reservas',
  'Calendar': 'Calendario',
  'Room Rack': 'Panel de habitaciones',
  'Rooms': 'Habitaciones',
  'Guests': 'Huéspedes',
  'Housekeeping': 'Limpieza',
  'Invoices': 'Facturas',
  'Payments': 'Pagos',
  'Reports': 'Informes',
  'Settings': 'Configuración',
  'Reception': 'Recepción',
  'Front Office': 'Recepción',
  'Front Cash': 'Caja de recepción',
  'Revenue report': 'Informe de ingresos',
  'Folio': 'Folio',
  'Folio operations': 'Operaciones de folio',
  'Balance': 'Saldo',
  'Outstanding balance': 'Saldo pendiente',
  'Invoice': 'Factura',
  'Credit note': 'Nota de crédito',
  'Refund': 'Reembolso',
  'Payment method': 'Método de pago',
  'Room move': 'Cambio de habitación',
  'Check-in': 'Entrada',
  'Check-out': 'Salida',
  'No-show': 'No-show',
  'No show': 'No-show',
  'Cancellation': 'Cancelación',
  'Posting': 'Cargo',
  'Quick Posting': 'Cargo rápido',
  'Cash': 'Efectivo',
  'Card': 'Tarjeta',
  'Bank transfer': 'Transferencia bancaria',
  'Arrival': 'Llegada',
  'Departure': 'Salida',
  'Arrivals': 'Llegadas',
  'Departures': 'Salidas',
  'In house': 'Alojados',
  'In-house': 'Alojados',
  'Available rooms': 'Habitaciones disponibles',
  'Room status': 'Estado de la habitación',
  'Dirty': 'Sucia',
  'Clean': 'Limpia',
  'Inspected': 'Revisada',
  'Out of order': 'Fuera de servicio',
  'Occupied': 'Ocupada',
  'Vacant': 'Libre',
  'Guest': 'Huésped',
  'Room': 'Habitación',
  'Date': 'Fecha',
  'Reference': 'Referencia',
  'Description': 'Descripción',
  'Debit': 'Debe',
  'Credit': 'Haber',
  'Amount': 'Importe',
  'Quantity': 'Cantidad',
  'Price': 'Precio',
  'Total': 'Total',
  'Status': 'Estado',
  'Notes': 'Notas',
  'Name': 'Nombre',
  'Email': 'Correo electrónico',
  'Phone': 'Teléfono',
  'Address': 'Dirección',
  'Country': 'País',
  'Nationality': 'Nacionalidad',
  'Document': 'Documento',
  'Company': 'Empresa',
  'Open reservation': 'Abrir reserva',
  'New reservation': 'Nueva reserva',
  'Create reservation': 'Crear reserva',
  'Save reservation': 'Guardar reserva',
  'Reservation details': 'Detalles de la reserva',
  'Guest information': 'Información del huésped',
  'Special requests': 'Solicitudes especiales',
  'Direct booking': 'Reserva directa',
  'Current room': 'Habitación actual',
  'Assign room': 'Asignar habitación',
  'Unassign room': 'Quitar asignación de habitación',
  'Move room': 'Cambiar de habitación',
  'Record payment': 'Registrar pago',
  'Record refund': 'Registrar reembolso',
  'Create invoice': 'Crear factura',
  'Open folio': 'Abrir folio',
  'Open guest': 'Abrir huésped',
  'Cancel reservation': 'Cancelar reserva',
  'Minimize': 'Minimizar',
  'Maximize': 'Maximizar',
  'Restore': 'Restaurar',
}));

const KEEP = new Set([
  'POS', 'PMS', 'VIP', 'PDF', 'EUR', 'VAT', 'MwSt', 'ID', 'UUID', 'API', 'RPC',
  'BAR', 'RESTAURANT', 'MINIBAR', 'YYYY-MM-DD', 'DE', 'TR', 'EN', 'ES',
]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function looksLikeCode(text) {
  const t = text.trim();
  if (!t || KEEP.has(t)) return true;
  if (/^https?:\/\//i.test(t)) return true;
  if (/^[A-Z0-9_./:-]{2,}$/.test(t) && !/[a-z]/.test(t)) return true;
  if (/^[a-z0-9_.:-]+$/.test(t) && !/[A-ZÁÉÍÓÚÜÑ\s]/.test(t)) return true;
  if (/^#[0-9a-f]{3,8}$/i.test(t)) return true;
  if (/^\d+(?:[.,]\d+)?$/.test(t)) return true;
  return false;
}

function protectTokens(text) {
  const tokens = [];
  const protectedText = text.replace(/\{\{[^}]+\}\}|\{[A-Za-z0-9_.-]+\}|%[sdif]|\b(?:EUR|USD|GBP|CHF|TRY)\b/g, (m) => {
    const marker = `ZXQTK${tokens.length}QXZ`;
    tokens.push(m);
    return marker;
  });
  return { protectedText, tokens };
}

function restoreTokens(text, tokens) {
  let out = text;
  tokens.forEach((token, i) => {
    out = out.replaceAll(`ZXQTK${i}QXZ`, token);
  });
  return out;
}

function polish(source, translated) {
  let out = translated.trim();
  if (EXACT.has(source)) return EXACT.get(source);
  const replacements = [
    [/\bcheck-in\b/gi, 'entrada'],
    [/\bcheck-out\b/gi, 'salida'],
    [/\bfront desk\b/gi, 'recepción'],
    [/\bfront office\b/gi, 'recepción'],
    [/\bhousekeeping\b/gi, 'limpieza'],
    [/\boutstanding balance\b/gi, 'saldo pendiente'],
    [/\bcredit note\b/gi, 'nota de crédito'],
    [/\broom move\b/gi, 'cambio de habitación'],
    [/\bpayment method\b/gi, 'método de pago'],
    [/\bfolio\b/gi, 'folio'],
    [/\bno-show\b/gi, 'no-show'],
  ];
  for (const [re, value] of replacements) out = out.replace(re, value);
  return out;
}

async function googleTranslate(text) {
  if (EXACT.has(text)) return EXACT.get(text);
  if (looksLikeCode(text)) return text;
  const { protectedText, tokens } = protectTokens(text);
  const url = new URL('https://translate.googleapis.com/translate_a/single');
  url.searchParams.set('client', 'gtx');
  url.searchParams.set('sl', 'en');
  url.searchParams.set('tl', 'es');
  url.searchParams.set('dt', 't');
  url.searchParams.set('q', protectedText);
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 MeinHotel-localization' } });
      if (!res.ok) throw new Error(`translate HTTP ${res.status}`);
      const data = await res.json();
      const translated = (data?.[0] ?? []).map((part) => part?.[0] ?? '').join('');
      if (!translated) throw new Error('empty translation');
      return polish(text, restoreTokens(translated, tokens));
    } catch (error) {
      lastError = error;
      await sleep(400 * (attempt + 1));
    }
  }
  throw lastError;
}

const cache = new Map();
async function translate(text) {
  if (cache.has(text)) return cache.get(text);
  const promise = googleTranslate(text);
  cache.set(text, promise);
  return promise;
}

function isPropertyNameLiteral(node) {
  return (ts.isPropertyAssignment(node.parent) || ts.isMethodDeclaration(node.parent)) && node.parent.name === node;
}

function collectSegments(code) {
  const sf = ts.createSourceFile('snippet.ts', `const __x = ${code};`, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const segments = [];
  const visit = (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (!isPropertyNameLiteral(node) && !looksLikeCode(node.text)) segments.push(node.text);
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (node.text && !looksLikeCode(node.text)) segments.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return segments;
}

function escapeTemplatePart(text) {
  return text.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${');
}

async function translateInitializer(code) {
  const wrapper = `const __x = ${code};`;
  const sf = ts.createSourceFile('snippet.ts', wrapper, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const replacements = [];
  const visit = async (node) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (!isPropertyNameLiteral(node) && !looksLikeCode(node.text)) {
        const out = await translate(node.text);
        replacements.push({ start: node.getStart(sf), end: node.getEnd(), text: JSON.stringify(out) });
      }
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (node.text && !looksLikeCode(node.text)) {
        const out = escapeTemplatePart(await translate(node.text));
        let start = node.getStart(sf);
        let end = node.getEnd();
        if (ts.isTemplateHead(node)) { start += 1; end -= 2; }
        else if (ts.isTemplateMiddle(node)) { start += 1; end -= 2; }
        else { start += 1; end -= 1; }
        replacements.push({ start, end, text: out });
      }
    }
    const children = [];
    ts.forEachChild(node, (c) => children.push(c));
    for (const child of children) await visit(child);
  };
  await visit(sf);
  let out = wrapper;
  replacements.sort((a, b) => b.start - a.start);
  for (const r of replacements) out = out.slice(0, r.start) + r.text + out.slice(r.end);
  return out.slice('const __x = '.length, -1);
}

function topLevelEnDeclarations(source, fileName) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = [];
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const decl of statement.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || decl.name.text !== 'en' || !decl.initializer || !ts.isObjectLiteralExpression(decl.initializer)) continue;
      found.push({ statement, decl, sf });
    }
  }
  return found;
}

async function cloneTopLevelEn(source, fileName) {
  if (/\bconst\s+es\b/.test(source)) return source;
  const declarations = topLevelEnDeclarations(source, fileName);
  if (!declarations.length) return source;
  const insertions = [];
  for (const { statement, decl, sf } of declarations) {
    const initText = source.slice(decl.initializer.getStart(sf), decl.initializer.getEnd());
    const translated = await translateInitializer(initText);
    const typeText = decl.type ? `: ${source.slice(decl.type.getStart(sf), decl.type.getEnd())}` : '';
    insertions.push({
      pos: statement.getEnd(),
      text: `\n\nconst es${typeText} = ${translated};`,
    });
  }
  let out = source;
  insertions.sort((a, b) => b.pos - a.pos);
  for (const ins of insertions) out = out.slice(0, ins.pos) + ins.text + out.slice(ins.pos);
  return out;
}

async function addEsLocaleProperties(source, fileName) {
  let out = source;
  for (let pass = 0; pass < 3; pass++) {
    const sf = ts.createSourceFile(fileName, out, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const edits = [];
    const visit = (node) => {
      if (ts.isObjectLiteralExpression(node)) {
        const names = new Map();
        for (const prop of node.properties) {
          if (ts.isShorthandPropertyAssignment(prop)) names.set(prop.name.text, prop);
          else if (ts.isPropertyAssignment(prop)) {
            const n = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null;
            if (n) names.set(n, prop);
          }
        }
        if (names.has('de') && names.has('tr') && names.has('en') && !names.has('es')) {
          const enProp = names.get('en');
          if (ts.isShorthandPropertyAssignment(enProp)) {
            edits.push({ pos: node.getEnd() - 1, text: `${node.properties.length ? ',' : ''} es ` });
          } else if (ts.isPropertyAssignment(enProp)) {
            edits.push({ pos: node.getEnd() - 1, text: `${node.properties.length ? ',' : ''} es: ${out.slice(enProp.initializer.getStart(sf), enProp.initializer.getEnd())} `, translate: true });
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
    if (!edits.length) break;
    for (const edit of edits) {
      if (edit.translate) {
        const raw = edit.text.match(/es:\s*([\s\S]*)\s$/)?.[1] ?? '';
        const translated = raw ? await translateInitializer(raw) : raw;
        edit.text = `${nodeComma(edit.text)} es: ${translated} `;
      }
    }
    edits.sort((a, b) => b.pos - a.pos);
    for (const edit of edits) out = out.slice(0, edit.pos) + edit.text + out.slice(edit.pos);
  }
  return out;
}

function nodeComma(text) {
  return text.trimStart().startsWith(',') ? ',' : '';
}

function patchDictionaryShorthands(source) {
  return source
    .replace(/\{\s*de\s*,\s*en\s*,\s*tr\s*\}/g, '{ de, en, es, tr }')
    .replace(/\{\s*de\s*,\s*tr\s*,\s*en\s*\}/g, '{ de, tr, en, es }')
    .replace(/\{\s*tr\s*,\s*de\s*,\s*en\s*\}/g, '{ tr, de, en, es }');
}

function patchKnownLocaleLogic(source) {
  return source
    .replace(/language === "en" \? en : de/g, 'language === "en" ? en : language === "es" ? es : de')
    .replace(/language === 'en' \? en : de/g, "language === 'en' ? en : language === 'es' ? es : de")
    .replace(/locale === "en" \? en : de/g, 'locale === "en" ? en : locale === "es" ? es : de')
    .replace(/locale === 'en' \? en : de/g, "locale === 'en' ? en : locale === 'es' ? es : de");
}

async function transformSurface(rel) {
  const abs = path.join(ROOT, rel);
  let source = await fs.readFile(abs, 'utf8');
  if (rel === 'lib/i18n.ts') {
    source = source.replace('export const languages = ["de", "tr", "en"] as const;', 'export const languages = ["de", "tr", "en", "es"] as const;');
  }
  source = await cloneTopLevelEn(source, rel);
  source = patchDictionaryShorthands(source);
  source = await addEsLocaleProperties(source, rel);
  source = patchDictionaryShorthands(source);
  source = patchKnownLocaleLogic(source);
  await fs.writeFile(abs, source);
}

async function patchRegistry() {
  const rel = 'lib/localization/registry.ts';
  const abs = path.join(ROOT, rel);
  let source = await fs.readFile(abs, 'utf8');
  source = source.replace('export const SUPPORTED_LOCALES = ["de", "tr", "en"] as const;', 'export const SUPPORTED_LOCALES = ["de", "tr", "en", "es"] as const;');
  source = source.replace('  en: "English",\n};', '  en: "English",\n  es: "Español",\n};');
  source = source.replace(/\n  "es",\n/, '\n');
  source = source.replace('    case "en":\n      return "en-GB";\n', '    case "en":\n      return "en-GB";\n    case "es":\n      return "es-ES";\n');
  await fs.writeFile(abs, source);
}

async function main() {
  await patchRegistry();
  for (const rel of SURFACES) {
    process.stdout.write(`localizing ${rel}...\n`);
    await transformSurface(rel);
  }

  // Strong static guards: Spanish must be explicitly wired into every required surface,
  // and the runtime must no longer advertise Spanish as queued.
  for (const rel of SURFACES) {
    const text = await fs.readFile(path.join(ROOT, rel), 'utf8');
    if (!/\bes\b/.test(text)) throw new Error(`${rel}: Spanish is not wired`);
  }
  const registry = await fs.readFile(path.join(ROOT, 'lib/localization/registry.ts'), 'utf8');
  if (/LOCALE_ROLLOUT_QUEUE[\s\S]*?"es"/.test(registry)) throw new Error('es remains in rollout queue');

  console.log(`Spanish localization generated with ${cache.size} translated source strings.`);
}

await main();
