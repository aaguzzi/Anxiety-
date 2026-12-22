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
// Then each is followed by a note: hours after a comma, a semicolon, a dash, in brackets or on their
// own, a name, a word in brackets, or an extension; and some have something before them. So are the
// corpus's helplines and short codes ('988', '116 123', '13 11 14', '0800 1111'…).
//
// Each entry, as in the corpus: [as written, number dialled, extension, what Settings says].

// [country, country code, trunk prefix ('' where there is none, '-' where numbers keep their 0 after
// the country code), [mobile, landline]]. A number is [area (or first group), [other groups], other
// ways its groups are written].
const PLACES = [
  ['Canada and the US', '1', '1', [['416', ['555', '0199']], ['647', ['555', '0123']]]],
  ['United Kingdom', '44', '0', [['7700', ['900123'], [['900', '123']]], ['20', ['7946', '0958']]]],
  ['Ireland', '353', '0', [['87', ['123', '4567']], ['1', ['234', '5678']]]],
  ['Australia', '61', '0', [['412', ['345', '678']], ['2', ['9876', '5432']]]],
  ['New Zealand', '64', '0', [['21', ['123', '4567']], ['9', ['123', '4567']]]],
  ['France', '33', '0', [['6', ['12', '34', '56', '78']], ['1', ['23', '45', '67', '89']]]],
  ['Germany', '49', '0', [['151', ['12345678'], [['1234', '5678']]], ['30', ['12345678'], [['1234', '5678']]], ['89', ['123', '456', '07']]]],
  ['Netherlands', '31', '0', [['6', ['12345678']], ['20', ['123', '4567']]]],
  ['Spain', '34', '', [['612', ['34', '56', '78'], [['345', '678']]], ['91', ['123', '45', '67']]]],
  ['Italy', '39', '-', [['333', ['123', '4567']], ['06', ['6982', '1234']]]],
  ['Belgium', '32', '0', [['470', ['12', '34', '56']], ['2', ['123', '45', '67']]]],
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
  ['Japan', '81', '0', [['90', ['1234', '5678']], ['3', ['1234', '5678']]]],
  ['Indonesia', '62', '0', [['812', ['3456', '78901']], ['21', ['1234', '5678']]]],
];

// Exit codes, and how each is written before the country code.
const EXITS = [['+', ['']], ['00', ['', ' ']], ['011', [' ', '-']], ['0011', [' ']], ['010', [' ']], ['001', [' ']]];

// What is written after the number: [text, extension sent, what Settings says].
const NOTES = [
  ['', '', ''],
  [', 24/7', '', 'left'],
  ['; 24/7', '', 'left'],
  [' - 24/7', '', 'left'],
  [' \u2013 24/7', '', 'left'],
  [' (24/7)', '', 'left'],
  [' 24/7', '', 'left'],
  [' 24 hrs', '', 'left'],
  [' 24h', '', 'left'],
  [' 24 h', '', 'left'],
  [' (24 horas)', '', 'left'],
  [' 9-5', '', 'left'],
  [', 9-5', '', 'left'],
  [' (Mon-Fri 9-5)', '', 'left'],
  [' 9am-5pm', '', 'left'],
  [' (8:30am - 4:30pm)', '', 'left'],
  [' after 6pm', '', 'left'],
  [' Apt 4', '', 'left'],
  [', 2nd line', '', 'left'],
  [' or text 234', '', 'left'],
  [' Mum', '', ''],
  [' (Mum)', '', ''],
  [', Mum', '', ''],
  [' - Mum', '', ''],
  [' (mobile)', '', ''],
  [' ext 12', '12', ''],
  [' x12', '12', ''],
  [', ext 12', '12', ''],
  [' (ext 12)', '12', ''],
  [',12', '12', ''],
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

// What is written before the number: [text, what Settings says].
const BEFORE = [['Mum ', ''], ['Mum: ', ''], ['Dad - ', ''], ['Apt 4, ', 'before'], ['Flat 2b: ', 'before'], ['24/7: ', 'before']];

const join = (groups, sep) => groups.join(sep);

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
for (const [, cc, trunk, numbers] of PLACES) {
  for (const n of numbers) {
    for (const [written, number, said] of ways(cc, trunk, n)) {
      for (const [note, ext, noteSaid] of NOTES) entries.push([written + note, number, ext, codes(said, noteSaid)]);
      for (const [before, beforeSaid] of BEFORE) entries.push([before + written, number, '', codes(beforeSaid, said)]);
    }
  }
}
for (const [written, number] of HELPLINES) {
  for (const [note, ext, noteSaid] of NOTES) entries.push([written + note, number, ext, noteSaid]);
  for (const call of CALL) entries.push([call + written, number, '', '']);
}
module.exports = entries;
module.exports.countries = PLACES.map(([country]) => country);
