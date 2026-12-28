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

let errors = 0;
for (const card of deck) {
  if (!categories.includes(card.category)) {
    console.error(`Carta ${card.id}: categoria inválida "${card.category}"`);
    errors++;
  }
  if (!Array.isArray(card.clues) || card.clues.length !== 20) {
    console.error(`Carta ${card.id} (${card.answer}): esperado 20 dicas, encontrado ${card.clues?.length}`);
    errors++;
  }
}

if (errors > 0) {
  process.exit(1);
}

console.log(`OK: ${deck.length} cartas validadas em ${categories.length} categorias.`);
