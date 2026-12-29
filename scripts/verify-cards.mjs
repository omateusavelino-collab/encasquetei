import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';

const cardsPath = resolve(process.cwd(), 'www', 'cards.js');
const code = readFileSync(cardsPath, 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(code, sandbox);

const categories = sandbox.window.ESCASQUETEI_CATEGORIES || [];
const deck = sandbox.window.ESCASQUETEI_BASE_DECK || [];

if (!categories.length || !deck.length) {
  console.error('Baralho ou categorias não encontrados em www/cards.js');
  process.exit(1);
}

const norm = (str) => String(str || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'o', 'a', 'os', 'as', 'ano', 'um', 'uma']);
const SPECIAL = /^(perca a vez|perca sua vez|avance \d+|volte \d+)/;
const GIVEAWAY = /letra [a-z]\b|comeca com|termina com|primeiro nome|tem apenas|quantas letras|\d+ letras/;
let errors = 0;
let obvious = 0;
for (const card of deck) {
  if (!categories.includes(card.category)) {
    console.error(`Carta ${card.id}: categoria inválida "${card.category}"`);
    errors++;
  }
  if (!Array.isArray(card.clues) || card.clues.length !== 20) {
    console.error(`Carta ${card.id} (${card.answer}): esperado 20 dicas, encontrado ${card.clues?.length}`);
    errors++;
  }
  // dica entregadora: cita a resposta, um apelido aceito, a letra inicial ou o tamanho da palavra
  const words = new Set([card.answer, ...(card.aliases || [])].flatMap((x) => norm(x).split(' ')).filter((t) => t.length >= 3 && !STOP.has(t)));
  (card.clues || []).forEach((clue, i) => {
    const n = norm(clue);
    if (SPECIAL.test(n)) return;
    const hit = n.split(' ').filter((w) => words.has(w));
    if (hit.length || GIVEAWAY.test(n)) {
      console.error(`Carta ${card.id} (${card.answer}), dica ${i + 1} entrega a resposta: "${clue}"`);
      obvious++;
      errors++;
    }
  });
}

if (errors > 0) {
  process.exit(1);
}

console.log(`OK: ${deck.length} cartas validadas em ${categories.length} categorias.`);
