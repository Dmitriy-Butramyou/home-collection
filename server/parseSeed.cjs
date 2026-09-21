const fs = require('fs');
const path = require('path');

const csvPath = path.join(__dirname, 'raw_library.csv');
const csv = fs.readFileSync(csvPath, 'utf8');

function parseCSVLine(text) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (inQuotes && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (c === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += c;
    }
  }
  result.push(cur.trim());
  return result;
}

const lines = csv.split(/\r?\n/).filter(l => l.trim().length > 0);
const header = parseCSVLine(lines[0]);
console.log('Header:', header);

const books = [];
let dimaFinishedCount = 0;
let mashaFinishedCount = 0;

for (let i = 1; i < lines.length; i++) {
  const parts = parseCSVLine(lines[i]);
  if (parts.length < 2) continue;
  const author = parts[0]?.trim();
  const title = parts[1]?.trim();
  if (!author && !title) continue;

  let rawLang = parts[2] ? parts[2].trim() : '';
  let lang = 'Russian';
  if (rawLang === 'eng') lang = 'English';
  else if (rawLang === 'de') lang = 'German';
  else if (rawLang === 'бел') lang = 'Belarusian';
  else if (rawLang) lang = rawLang;

  let genre = parts[4] ? parts[4].trim() : '';
  let dimaRaw = parts[5] ? parts[5].trim().toUpperCase() : 'FALSE';
  let mashaRaw = parts[6] ? parts[6].trim().toUpperCase() : 'FALSE';

  const dimaFinished = dimaRaw === 'TRUE';
  const mashaFinished = mashaRaw === 'TRUE';

  if (dimaFinished) dimaFinishedCount++;
  if (mashaFinished) mashaFinishedCount++;

  books.push({
    id: 'book_' + i,
    author,
    title,
    language: lang || 'Russian',
    genre: genre || '',
    dimaStatus: dimaFinished ? 'Finished' : 'Not Read',
    mashaStatus: mashaFinished ? 'Finished' : 'Not Read',
    dimaDateFinished: dimaFinished ? '2025-01-15' : undefined,
    mashaDateFinished: mashaFinished ? '2025-01-15' : undefined,
    coverUrl: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });
}

console.log('Total parsed books:', books.length);
console.log('Dima finished count:', dimaFinishedCount, '(Expected: 43)');
console.log('Masha finished count:', mashaFinishedCount, '(Expected: 67)');

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'library.json'), JSON.stringify(books, null, 2));

const srcDataDir = path.join(__dirname, '..', 'src', 'data');
if (!fs.existsSync(srcDataDir)) fs.mkdirSync(srcDataDir, { recursive: true });
fs.writeFileSync(path.join(srcDataDir, 'initialBooks.json'), JSON.stringify(books, null, 2));

console.log('Generated data/library.json and src/data/initialBooks.json successfully!');
