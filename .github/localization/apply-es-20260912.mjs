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
  'Save': 'Guardar', 'Save changes': 'Guardar cambios', 'Delete': 'Eliminar',
  'Cancel': 'Cancelar', 'Close': 'Cerrar', 'Create': 'Crear', 'Edit': 'Editar',
  'Open': 'Abrir', 'Search': 'Buscar', 'Apply filters': 'Aplicar filtros',
  'Previous': 'Anterior', 'Next': 'Siguiente', 'Today': 'Hoy',
  'Try again': 'Intentar de nuevo', 'Yes': 'Sí', 'No': 'No',
  'Payment status': 'Estado del pago', 'Filter': 'Filtro', 'Dashboard': 'Panel',
  'Reservations': 'Reservas', 'Calendar': 'Calendario', 'Room Rack': 'Panel de habitaciones',
  'Rooms': 'Habitaciones', 'Guests': 'Huéspedes', 'Housekeeping': 'Limpieza',
  'Invoices': 'Facturas', 'Payments': 'Pagos', 'Reports': 'Informes',
  'Settings': 'Configuración', 'Reception': 'Recepción', 'Front Office': 'Recepción',
  'Front Cash': 'Caja de recepción', 'Revenue report': 'Informe de ingresos',
  'Folio': 'Folio', 'Folio operations': 'Operaciones de folio', 'Balance': 'Saldo',
  'Outstanding balance': 'Saldo pendiente', 'Invoice': 'Factura',
  'Credit note': 'Nota de crédito', 'Refund': 'Reembolso',
  'Payment method': 'Método de pago', 'Room move': 'Cambio de habitación',
  'Check-in': 'Entrada', 'Check-out': 'Salida', 'No-show': 'No-show',
  'No show': 'No-show', 'Cancellation': 'Cancelación', 'Posting': 'Cargo',
  'Quick Posting': 'Cargo rápido', 'Cash': 'Efectivo', 'Card': 'Tarjeta',
  'Bank transfer': 'Transferencia bancaria', 'Arrival': 'Llegada', 'Departure': 'Salida',
  'Arrivals': 'Llegadas', 'Departures': 'Salidas', 'In house': 'Alojados',
  'In-house': 'Alojados', 'Available rooms': 'Habitaciones disponibles',
  'Room status': 'Estado de la habitación', 'Dirty': 'Sucia', 'Clean': 'Limpia',
  'Inspected': 'Revisada', 'Out of order': 'Fuera de servicio', 'Occupied': 'Ocupada',
  'Vacant': 'Libre', 'Guest': 'Huésped', 'Room': 'Habitación', 'Date': 'Fecha',
  'Reference': 'Referencia', 'Description': 'Descripción', 'Debit': 'Debe',
  'Credit': 'Haber', 'Amount': 'Importe', 'Quantity': 'Cantidad', 'Price': 'Precio',
  'Total': 'Total', 'Status': 'Estado', 'Notes': 'Notas', 'Name': 'Nombre',
  'Email': 'Correo electrónico', 'Phone': 'Teléfono', 'Address': 'Dirección',
  'Country': 'País', 'Nationality': 'Nacionalidad', 'Document': 'Documento',
  'Company': 'Empresa', 'Open reservation': 'Abrir reserva',
  'New reservation': 'Nueva reserva', 'Create reservation': 'Crear reserva',
  'Save reservation': 'Guardar reserva', 'Reservation details': 'Detalles de la reserva',
  'Guest information': 'Información del huésped', 'Special requests': 'Solicitudes especiales',
  'Direct booking': 'Reserva directa', 'Current room': 'Habitación actual',
  'Assign room': 'Asignar habitación', 'Unassign room': 'Quitar asignación de habitación',
  'Move room': 'Cambiar de habitación', 'Record payment': 'Registrar pago',
  'Record refund': 'Registrar reembolso', 'Create invoice': 'Crear factura',
  'Open folio': 'Abrir folio', 'Open guest': 'Abrir huésped',
  'Cancel reservation': 'Cancelar reserva', 'Minimize': 'Minimizar',
  'Maximize': 'Maximizar', 'Restore': 'Restaurar', 'Point of sale': 'Punto de venta',
  'Sample data': 'Datos de ejemplo', 'Back to PMS': 'Volver al PMS', 'New': 'Nuevo',
  'Action failed': 'La acción ha fallado',
}));

const KEEP = new Set([
  'POS', 'PMS', 'VIP', 'PDF', 'EUR', 'VAT', 'MwSt', 'ID', 'UUID', 'API', 'RPC',
  'BAR', 'RESTAURANT', 'MINIBAR', 'YYYY-MM-DD', 'DE', 'TR', 'EN', 'ES',
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function looksLikeCode(text) {
  const value = text.trim();
  if (!value || KEEP.has(value)) return true;
  if (/^https?:\/\//i.test(value)) return true;
  if (/^[A-Z0-9_./:-]{2,}$/.test(value) && !/[a-z]/.test(value)) return true;
  if (/^[a-z0-9_.:-]+$/.test(value) && !/\s/.test(value)) return true;
  if (/^#[0-9a-f]{3,8}$/i.test(value)) return true;
  if (/^\d+(?:[.,]\d+)?$/.test(value)) return true;
  return false;
}

function protectTokens(text) {
  const tokens = [];
  const protectedText = text.replace(/\{\{[^}]+\}\}|\{[A-Za-z0-9_.-]+\}|%[sdif]|\b(?:EUR|USD|GBP|CHF|TRY)\b/g, (match) => {
    const marker = `ZXQTK${tokens.length}QXZ`;
    tokens.push(match);
    return marker;
  });
  return { protectedText, tokens };
}

function restoreTokens(text, tokens) {
  let output = text;
  tokens.forEach((token, index) => {
    output = output.replaceAll(`ZXQTK${index}QXZ`, token);
  });
  return output;
}

function polish(source, translated) {
  if (EXACT.has(source)) return EXACT.get(source);
  let output = translated.trim();
  const replacements = [
    [/\bcheck-in\b/gi, 'entrada'], [/\bcheck-out\b/gi, 'salida'],
    [/\bfront desk\b/gi, 'recepción'], [/\bfront office\b/gi, 'recepción'],
    [/\bhousekeeping\b/gi, 'limpieza'], [/\boutstanding balance\b/gi, 'saldo pendiente'],
    [/\bcredit note\b/gi, 'nota de crédito'], [/\broom move\b/gi, 'cambio de habitación'],
    [/\bpayment method\b/gi, 'método de pago'], [/\bfolio\b/gi, 'folio'],
    [/\bno-show\b/gi, 'no-show'],
  ];
  for (const [pattern, replacement] of replacements) output = output.replace(pattern, replacement);
  return output;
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
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 MeinHotel-localization' } });
      if (!response.ok) throw new Error(`translate HTTP ${response.status}`);
      const data = await response.json();
      const translated = (data?.[0] ?? []).map((part) => part?.[0] ?? '').join('');
      if (!translated) throw new Error('empty translation');
      return polish(text, restoreTokens(translated, tokens));
    } catch (error) {
      lastError = error;
      await sleep(350 * (attempt + 1));
    }
  }
  throw lastError;
}

const cache = new Map();
async function translate(text) {
  if (!cache.has(text)) cache.set(text, googleTranslate(text));
  return cache.get(text);
}

function isPropertyName(node) {
  return (ts.isPropertyAssignment(node.parent) || ts.isMethodDeclaration(node.parent)) && node.parent.name === node;
}

function escapeTemplatePart(text) {
  return text.replaceAll('\\', '\\\\').replaceAll('`', '\\`').replaceAll('${', '\\${');
}

async function translateInitializer(code) {
  const prefix = 'const __x = ';
  const wrapper = `${prefix}${code};`;
  const sf = ts.createSourceFile('snippet.ts', wrapper, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const replacements = [];

  async function visit(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (!isPropertyName(node) && !looksLikeCode(node.text)) {
        const translated = await translate(node.text);
        replacements.push({ start: node.getStart(sf), end: node.getEnd(), text: JSON.stringify(translated) });
      }
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (node.text && !looksLikeCode(node.text)) {
        const translated = escapeTemplatePart(await translate(node.text));
        let start = node.getStart(sf);
        let end = node.getEnd();
        if (ts.isTemplateHead(node)) { start += 1; end -= 2; }
        else if (ts.isTemplateMiddle(node)) { start += 1; end -= 2; }
        else { start += 1; end -= 1; }
        replacements.push({ start, end, text: translated });
      }
    }
    const children = [];
    ts.forEachChild(node, (child) => children.push(child));
    for (const child of children) await visit(child);
  }

  await visit(sf);
  let output = wrapper;
  replacements.sort((a, b) => b.start - a.start);
  for (const replacement of replacements) {
    output = output.slice(0, replacement.start) + replacement.text + output.slice(replacement.end);
  }
  return output.slice(prefix.length, -1);
}

function getTopLevelEn(source, fileName) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const declarations = [];
  for (const statement of sf.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'en' || !declaration.initializer) continue;
      let initializer = declaration.initializer;
      while (ts.isAsExpression(initializer) || ts.isSatisfiesExpression(initializer) || ts.isParenthesizedExpression(initializer)) initializer = initializer.expression;
      if (!ts.isObjectLiteralExpression(initializer)) continue;
      declarations.push({ statement, declaration, initializer, sf });
    }
  }
  return declarations;
}

async function cloneEnglishDictionary(source, fileName) {
  if (/\bconst\s+es\b/.test(source)) return source;
  const declarations = getTopLevelEn(source, fileName);
  if (!declarations.length) return source;
  const insertions = [];
  for (const { statement, declaration, initializer, sf } of declarations) {
    const initializerText = source.slice(initializer.getStart(sf), initializer.getEnd());
    const translated = await translateInitializer(initializerText);
    const typeText = declaration.type ? `: ${source.slice(declaration.type.getStart(sf), declaration.type.getEnd())}` : '';
    insertions.push({ pos: statement.getEnd(), text: `\n\nconst es${typeText} = ${translated};` });
  }
  let output = source;
  insertions.sort((a, b) => b.pos - a.pos);
  for (const insertion of insertions) output = output.slice(0, insertion.pos) + insertion.text + output.slice(insertion.pos);
  return output;
}

function addSpanishToDictionaryMaps(source) {
  return source
    .replace(/\{\s*de\s*,\s*en\s*,\s*tr\s*\}/g, '{ de, en, es, tr }')
    .replace(/\{\s*de\s*,\s*tr\s*,\s*en\s*\}/g, '{ de, tr, en, es }')
    .replace(/\{\s*tr\s*,\s*de\s*,\s*en\s*\}/g, '{ tr, de, en, es }')
    .replace(/\{\s*en\s*,\s*de\s*,\s*tr\s*\}/g, '{ en, es, de, tr }')
    .replace(/\{\s*en\s*,\s*tr\s*,\s*de\s*\}/g, '{ en, es, tr, de }');
}

async function addSpanishToInlineLocaleObjects(source, fileName) {
  let output = source;
  for (let pass = 0; pass < 4; pass += 1) {
    const sf = ts.createSourceFile(fileName, output, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const edits = [];
    function visit(node) {
      if (ts.isObjectLiteralExpression(node)) {
        const props = new Map();
        for (const prop of node.properties) {
          if (ts.isShorthandPropertyAssignment(prop)) props.set(prop.name.text, prop);
          if (ts.isPropertyAssignment(prop) && (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))) props.set(prop.name.text, prop);
        }
        if (props.has('de') && props.has('tr') && props.has('en') && !props.has('es')) {
          const en = props.get('en');
          if (ts.isShorthandPropertyAssignment(en)) {
            edits.push({ pos: node.getEnd() - 1, text: `${node.properties.length ? ',' : ''} es ` });
          } else if (ts.isPropertyAssignment(en)) {
            edits.push({ pos: node.getEnd() - 1, raw: output.slice(en.initializer.getStart(sf), en.initializer.getEnd()), comma: node.properties.length ? ',' : '' });
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(sf);
    if (!edits.length) break;
    for (const edit of edits) {
      if (edit.raw !== undefined) edit.text = `${edit.comma} es: ${await translateInitializer(edit.raw)} `;
    }
    edits.sort((a, b) => b.pos - a.pos);
    for (const edit of edits) output = output.slice(0, edit.pos) + edit.text + output.slice(edit.pos);
  }
  return output;
}

function patchLocaleBranches(source) {
  return source
    .replace(/language === "en" \? en : de/g, 'language === "en" ? en : language === "es" ? es : de')
    .replace(/language === 'en' \? en : de/g, "language === 'en' ? en : language === 'es' ? es : de")
    .replace(/locale === "en" \? en : de/g, 'locale === "en" ? en : locale === "es" ? es : de')
    .replace(/locale === 'en' \? en : de/g, "locale === 'en' ? en : locale === 'es' ? es : de");
}

async function patchRegistry() {
  const file = path.join(ROOT, 'lib/localization/registry.ts');
  let source = await fs.readFile(file, 'utf8');
  source = source.replace('export const SUPPORTED_LOCALES = ["de", "tr", "en"] as const;', 'export const SUPPORTED_LOCALES = ["de", "tr", "en", "es"] as const;');
  source = source.replace('  en: "English",\n};', '  en: "English",\n  es: "Español",\n};');
  source = source.replace(/\n\s*"es",\n/, '\n');
  source = source.replace('    case "en":\n      return "en-GB";\n', '    case "en":\n      return "en-GB";\n    case "es":\n      return "es-ES";\n');
  await fs.writeFile(file, source);
}

async function transformSurface(relativePath) {
  const file = path.join(ROOT, relativePath);
  let source = await fs.readFile(file, 'utf8');
  if (relativePath === 'lib/i18n.ts') {
    source = source.replace('export const languages = ["de", "tr", "en"] as const;', 'export const languages = ["de", "tr", "en", "es"] as const;');
  }
  source = await cloneEnglishDictionary(source, relativePath);
  source = addSpanishToDictionaryMaps(source);
  source = await addSpanishToInlineLocaleObjects(source, relativePath);
  source = addSpanishToDictionaryMaps(source);
  source = patchLocaleBranches(source);
  await fs.writeFile(file, source);
}

async function main() {
  await patchRegistry();
  for (const relativePath of SURFACES) {
    console.log(`localizing ${relativePath}...`);
    await transformSurface(relativePath);
  }

  const registry = await fs.readFile(path.join(ROOT, 'lib/localization/registry.ts'), 'utf8');
  const queueBody = registry.match(/LOCALE_ROLLOUT_QUEUE\s*=\s*\[([\s\S]*?)\]\s*as const/)?.[1] ?? '';
  if (/"es"/.test(queueBody)) throw new Error('es remains in rollout queue');
  if (!/SUPPORTED_LOCALES\s*=\s*\[[^\]]*"es"/.test(registry)) throw new Error('es not registered as supported');

  for (const relativePath of SURFACES) {
    const source = await fs.readFile(path.join(ROOT, relativePath), 'utf8');
    if (!/\bes\b/.test(source)) throw new Error(`${relativePath}: Spanish is not wired`);
  }

  console.log(`Spanish localization generated from ${cache.size} distinct English source strings.`);
}

await main();
