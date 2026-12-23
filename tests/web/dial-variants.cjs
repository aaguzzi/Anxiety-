// Every way of writing a person's mobile and landline in each country tests/web/dial-corpus.cjs
// covers, each with every note the corpus has after a number, and what SOS must dial. Generated, so
// that a rule written for one way of writing numbers is checked against all the others:
// tests/web/sos.cjs runs every entry through src/lib/phone.ts, as it does the corpus.
//
// Each number is written:
// - as at home: groups apart by spaces, dashes, dots or nothing, the area code (with the trunk 0 or
//   1, where there is one) in brackets or not;
// - from abroad: after '+', '00', or another country's exit code (011 from North America, 0011 from
//   Australia, 010 from Japan, 001 from Indonesia or Korea), with spaces, dashes, dots, brackets
//   round the area code or none, and, where numbers have a trunk 0, that 0 written after the country
//   code as people do ('+44 (0)20', '+44 (0) 20', '+44 020', '+44 0 20', '+44 (020)'): not dialled,
//   and said so.
// Then each is followed by a note: every way of writing opening hours the corpus has, after a comma,
// a semicolon, a dash, in brackets or on their own, a name, a word in brackets, or an extension (also
// after hours: '24/7 ext 12'); and each has every one of those hours before it, or a name or an
// address. Then two numbers in one field: each of a country's numbers followed by another of its own
// and by a number from elsewhere, after a space, a comma, a slash, 'or' or '&'. So are the corpus's
// helplines and short codes ('988', '116 123', '13 11 14', '0800 1111'…).
// Among them, numbers that start as North America's and Japan's exit codes do, written at home:
// mobiles in Korea and Egypt (010, 011), Beijing (010), Rotterdam and Wavre (010), Sapporo,
// Johannesburg, Delhi and Buenos Aires (011), Leeds, Sheffield, Nottingham and Leicester (0113-0116).
//
// Each entry, as in the corpus: [as written, number dialled, extension, what Settings says], and
// then whether it is one plain phone number, which Settings does not warn about: digits, spaces,
// dashes and dots, brackets round one group, '(0)' after the country code, an extension after 'ext',
// 'x' or ','; every digit dialled. Anything else gets the warning that there is more than a number.
// Last, the country the number is from ('helplines' for the helplines), which
// tests/web/dial-properties.cjs uses to take its sample from every country.

// [country, country code, trunk prefix ('' where there is none, '-' where numbers keep their 0 after
// the country code), [mobile, landline]]. A number is [area (or first group), [other groups], other
// ways its groups are written].
const PLACES = [
  ['Canada and the US', '1', '1', [['416', ['555', '0199']], ['647', ['555', '0123']]]],
  ['United Kingdom', '44', '0', [['7700', ['900123'], [['900', '123']]], ['20', ['7946', '0958']],
    ['113', ['496', '0000']], ['114', ['496', '0000']], ['115', ['496', '0000']], ['116', ['496', '0000']]]],
  ['Ireland', '353', '0', [['87', ['123', '4567']], ['1', ['234', '5678']]]],
  ['Australia', '61', '0', [['412', ['345', '678']], ['2', ['9876', '5432']]]],
  ['New Zealand', '64', '0', [['21', ['123', '4567']], ['9', ['123', '4567']]]],
  ['France', '33', '0', [['6', ['12', '34', '56', '78']], ['1', ['23', '45', '67', '89']]]],
  ['Germany', '49', '0', [['151', ['12345678'], [['1234', '5678']]], ['30', ['12345678'], [['1234', '5678']]], ['89', ['123', '456', '07']]]],
  ['Netherlands', '31', '0', [['6', ['12345678']], ['20', ['123', '4567']], ['10', ['412', '0456']]]],
  ['Spain', '34', '', [['612', ['34', '56', '78'], [['345', '678']]], ['91', ['123', '45', '67']]]],
  ['Italy', '39', '-', [['333', ['123', '4567']], ['06', ['6982', '1234']]]],
  ['Belgium', '32', '0', [['470', ['12', '34', '56']], ['2', ['123', '45', '67']], ['10', ['12', '03', '45']]]],
  ['Switzerland', '41', '0', [['79', ['123', '45', '67']], ['44', ['123', '45', '67']]]],
  ['Austria', '43', '0', [['664', ['1234567']], ['1', ['234', '5678']]]],
  ['Sweden', '46', '0', [['70', ['123', '45', '67']], ['8', ['123', '456', '78']]]],
  ['Norway', '47', '', [['412', ['34', '567']], ['22', ['12', '34', '56']]]],
  ['Denmark', '45', '', [['20', ['12', '34', '56']], ['33', ['12', '34', '56']]]],
  ['Finland', '358', '0', [['40', ['123', '4567']], ['9', ['1234', '5678']]]],
  ['Poland', '48', '', [['512', ['345', '678']], ['22', ['123', '45', '67']]]],
  ['Portugal', '351', '', [['912', ['345', '678']], ['21', ['123', '4567']]]],
  ['Greece', '30', '', [['694', ['123', '4567']], ['21', ['0123', '4567']]]],
  ['Hungary', '36', '06', [['20', ['123', '4567']], ['1', ['234', '5678']]]],
  ['Russia', '7', '8', [['912', ['345', '67', '89']], ['495', ['123', '12', '12'], [['123', '12-12']]]]],
  ['Mexico', '52', '', [['55', ['1234', '5678']], ['33', ['1234', '5678']]]],
  ['Japan', '81', '0', [['90', ['1234', '5678']], ['3', ['1234', '5678']], ['11', ['234', '0567']]]],
  ['Indonesia', '62', '0', [['812', ['3456', '78901']], ['21', ['1234', '5678']]]],
  ['South Korea', '82', '0', [['10', ['1234', '5678']], ['2', ['1234', '5678']]]],
  ['Egypt', '20', '0', [['10', ['1234', '5678']], ['11', ['2345', '6789']], ['2', ['1234', '5678']]]],
  ['China', '86', '0', [['10', ['6552', '0988']], ['21', ['6123', '4567']]]],
  ['South Africa', '27', '0', [['82', ['123', '4567']], ['11', ['482', '0123']]]],
  ['India', '91', '0', [['98765', ['43210']], ['11', ['2345', '6789']]]],
  ['Argentina', '54', '0', [['11', ['4123', '4567']]]],
];

// Exit codes, and how each is written before the country code.
const EXITS = [['+', ['']], ['00', ['', ' ']], ['011', [' ', '-']], ['0011', [' ']], ['010', [' ']], ['001', [' ']]];

// Opening hours, every way the corpus writes them after a number (and, below, before one).
const HOURS = ['24/7', '(24/7)', '24-7', '(24-7)', '24x7', '24/7/365', '24 hrs', '24hrs', '24h', '24 h', '(24h)', '24 hours',
  '(24 hours)', '(24 horas)', '(24 heures)', '24 Std.', '24 ore', '24h/24', '(24h/24, 7j/7)', '9-5', '(9-5)', '(9 - 5)', '9/5',
  '(Mon-Fri 9-5)', 'Mon-Fri 9-5', '9am-5pm', '9am to 5pm', '(8:30am - 4:30pm)', '8:30-4:30', '(9:00-17:00)', '9.30-5', '10-12',
  '09-17', '(09-17)', '08-20', '(7 days)', '365 days a year', '(365 days a year)'];

// What is written after the number: [text, extension sent, what Settings says, one plain number].
const NOTES = [
  ['', '', '', true],
  ...HOURS.map(h => [` ${h}`, '', 'left']),
  [', 24/7', '', 'left'],
  ['; 24/7', '', 'left'],
  [' - 24/7', '', 'left'],
  [' \u2013 24/7', '', 'left'],
  [', 9-5', '', 'left'],
  [', 09:00', '', 'left'],
  [', 365 days a year', '', 'left'],
  [' after 6pm', '', 'left'],
  [' Apt 4', '', 'left'],
  [' day or night', '', ''],
  [' days', '', ''],
  [' 365 days', '', 'left'],
  [' (7 x 24)', '', 'left'],
  [' open 7 x 24', '', 'left'],
  [' 7x24', '', 'left'],
  [', 2nd line', '', 'left'],
  [' or text 234', '', 'left'],
  [' Mum', '', ''],
  [' (Mum)', '', ''],
  [', Mum', '', ''],
  [' - Mum', '', ''],
  [' (mobile)', '', ''],
  [' ext 12', '12', '', true],
  [' x12', '12', '', true],
  [', ext 12', '12', '', true],
  [' (ext 12)', '12', ''],
  [',12', '12', '', true],
  // An extension with a word after it is sent; the word is not dialled. (After ', ', one or two
  // digits and a word are not one: ', 2 rings', ', 1 for veterans', ', 2 Smith St'.)
  [',2041 Sam', '2041', ''],
  [', 2041 front desk', '2041', ''],
  // An extension after hours is still sent; the hours are not dialled.
  [' 24/7 ext 12', '12', 'left'],
  [', 24/7, ext 12', '12', 'left'],
  [' (24 hrs), ext 12', '12', 'left'],
];

// Helplines and short codes from the corpus, as written, and what is dialled: the same notes after
// them, and a word or two before them.
const HELPLINES = [
  ['988', '988'], ['9-8-8', '988'], ['911', '911'], ['211', '211'], ['811', '811'], ['741741', '741741'], ['686868', '686868'],
  ['1-800-273-8255', '18002738255'], ['1 800 668 6868', '18006686868'], ['116 123', '116123'], ['111', '111'], ['999', '999'],
  ['0800 1111', '08001111'], ['0800 58 58 58', '0800585858'], ['85258', '85258'], ['0300 123 3393', '03001233393'],
  ['1800 247 247', '1800247247'], ['50808', '50808'], ['13 11 14', '131114'], ['1300 22 4636', '1300224636'],
  ['1800 55 1800', '1800551800'], ['000', '000'], ['1737', '1737'], ['0800 543 354', '0800543354'], ['0508 828 865', '0508828865'],
  ['3114', '3114'], ['0800 111 0 111', '08001110111'], ['113', '113'], ['0800-0113', '08000113'], ['024', '024'],
  ['717 003 717', '717003717'], ['143', '143'], ['142', '142'], ['90101', '90101'], ['112', '112'],
];
const CALL = ['Call ', 'Text ', 'Helpline: '];

// What is written before the number: [text, what Settings says]. Hours are never dialled, however
// they are written: '09-17 416 555 0199' is 416 555 0199 (only Hungary's '06-20 123 4567' starts like
// a range, its trunk prefix and area code).
const BEFORE = [['Mum ', ''], ['Mum: ', ''], ['Dad - ', ''], ['Apt 4, ', 'before'], ['Flat 2b: ', 'before'], ['24/7: ', 'before'],
  ...HOURS.map(h => [`${h} `, 'before']), ['9-5: ', 'before'], ['09-17: ', 'before'], ['24/7, ', 'before'], ['24/7 - ', 'before']];

const join = (groups, sep) => groups.join(sep);
// One plain number as written: no slash ('06/20 123 4567', '030/1234567' are more than that).
const plainForm = written => !written.includes('/');

function* ways(cc, trunk, [area, rest, others = []]) {
  const groupings = [rest, ...others];
  const national = trunk === '-' ? '' : trunk;
  const only = t => t.replace(/\D/g, '');
  // At home: a trunk 0 written with the area code, a longer trunk prefix apart from it ('06 20',
  // '8 495'), North America's 1 apart or left out.
  const heads = cc === '1' ? [['', area], ['1', area]] : [[national, area]];
  for (const g of groupings) {
    for (const [t, a] of heads) {
      const lead = t === '0' ? [t + a] : t ? [t, a] : [a];
      const want = only(t + a + rest.join(''));
      for (const sep of [' ', '-', '.', '']) yield [join([...lead, ...g], sep), want, ''];
      // The area code in brackets: '(020) 7946 0958', '1 (416) 555-0199', '(06-20) 123-4567'.
      const br = t === '0' || !t ? `(${t}${a})` : t === '06' ? `(06-${a})` : `${t} (${a})`;
      yield [`${br} ${join(g, ' ')}`, want, ''];
      yield [`${br} ${join(g, '-')}`, want, ''];
      yield [`${br}${join(g, '-')}`, want, ''];
      if (cc === '36') yield [`06/${a} ${join(g, ' ')}`, want, ''];
    }
  }
  // From abroad.
  for (const [exit, joins] of EXITS) {
    for (const j of joins) {
      const head = exit + j + cc;
      const want = (exit === '+' ? '+' : '') + only(exit + cc + area + rest.join(''));
      for (const g of groupings) {
        for (const sep of [' ', '-', '.']) yield [`${head}${sep}${join([area, ...g], sep)}`, want, ''];
        yield [`${head} ${area} ${join(g, '-')}`, want, ''];
        yield [`${head} (${area}) ${join(g, ' ')}`, want, ''];
        yield [`${head} (${area}) ${join(g, '-')}`, want, ''];
        if (exit === '+') yield [head + area + g.join(''), want, ''];
        // The trunk 0 written after the country code: not dialled, and Settings says so.
        if (trunk === '0') {
          yield [`${head} (0)${area} ${join(g, ' ')}`, want, 'trunk'];
          yield [`${head} (0) ${area} ${join(g, ' ')}`, want, 'trunk'];
          yield [`${head} 0${area} ${join(g, ' ')}`, want, 'trunk'];
          yield [`${head} 0 ${area} ${join(g, ' ')}`, want, 'trunk'];
          yield [`${head} (0${area}) ${join(g, ' ')}`, want, 'trunk'];
          yield [`${head}-(0)${area}-${join(g, '-')}`, want, 'trunk'];
        }
      }
    }
  }
}

const codes = (...c) => c.filter(Boolean).join('+');
const entries = [];
for (const [country, cc, trunk, numbers] of PLACES) {
  for (const n of numbers) {
    for (const [written, number, said] of ways(cc, trunk, n)) {
      for (const [note, ext, noteSaid, plain = false] of NOTES) entries.push([written + note, number, ext, codes(said, noteSaid), plain && plainForm(written), country]);
      for (const [before, beforeSaid] of BEFORE) entries.push([before + written, number, '', codes(beforeSaid, said), false, country]);
    }
  }
}
for (const [written, number] of HELPLINES) {
  for (const [note, ext, noteSaid, plain = false] of NOTES) entries.push([written + note, number, ext, noteSaid, plain && plainForm(written), 'helplines']);
  for (const call of CALL) entries.push([call + written, number, '', '', false, 'helplines']);
}

// Two numbers in one field: the first is dialled, and Settings says so. Each number of a country,
// written at home (grouped with spaces, with dashes, or not at all) and from abroad after '+' or
// '00', followed by each other number of that country and by a mobile in North America, the UK and
// Australia, written the same ways.
const SECOND = ['416 555 0123', '07700 900124', '0412 345 679', '+1 416 555 0123', '+44 7700 900124'];
const BETWEEN = [' ', ', ', ' / ', ' or ', ' & ', '; '];
function* written2(cc, trunk, [area, rest]) {
  const national = trunk === '-' ? '' : trunk;
  const t = cc === '1' ? '' : national;
  const head = t === '0' ? [t + area] : t ? [t, area] : [area];
  const only = x => x.replace(/\D/g, '');
  const want = only(t + area + rest.join(''));
  yield [[...head, ...rest].join(' '), want, ''];
  yield [[...head, ...rest].join('-'), want, ''];
  yield [[...head, ...rest].join(''), want, ''];
  yield [`+${cc} ${[area, ...rest].join(' ')}`, `+${cc}${area}${rest.join('')}`, ''];
  yield [`00${cc} ${[area, ...rest].join(' ')}`, `00${cc}${area}${rest.join('')}`, ''];
}
for (const [country, cc, trunk, numbers] of PLACES) {
  const forms = numbers.map(n => [...written2(cc, trunk, n)]);
  forms.forEach((first, a) => {
    const others = [...forms.filter((_, b) => b !== a).flat().map(([w]) => w), ...SECOND];
    for (const [written, number, said] of first) {
      for (const second of others) {
        for (const between of BETWEEN) entries.push([written + between + second, number, '', codes(said, 'first'), false, country]);
      }
    }
  });
}
module.exports = entries;
module.exports.countries = PLACES.map(([country]) => country);
