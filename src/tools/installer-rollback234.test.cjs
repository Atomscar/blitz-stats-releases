'use strict';
/* П23RB234 (QC 18:14): пустой снимок версии при откате оставлял в
 * реестре новую версию поверх прежних файлов, откат переезда писал
 * пустую версию и имя с хвостовым пробелом, ссылки не восстанавливал.
 * Сторож паритета: маркер дополняет снимок, пустой снимок удаляет
 * версию в обоих откатах, ссылки восстанавливаются или удаляются. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

function check(text) {
  assert.ok(text.includes('П23RB234'), 'нет ремонта пустого снимка');
  // ПBA234: поля обоих откатов — одним макросом
  // RestorePrevRegistrationFields234, вставленным в откат переезда
  // и в откат поверх той же папки; удаление пустого снимка одно в
  // макросе, вставок две.
  assert.ok(
    (text.match(/DeleteRegValue HKLM "\$\{UNINST_KEY\}" "DisplayVersion"/g) || []).length >= 1 &&
      (text.match(/!insertmacro RestorePrevRegistrationFields234/g) || []).length >= 2,
    'пустой снимок не удаляет версию в обоих откатах',
  );
  for (const field of ['URLInfoAbout', 'HelpLink']) {
    assert.ok(
      text.includes(`DeleteRegValue HKLM "\${UNINST_KEY}" "${field}"`),
      field + ' при откате переезда не удаляется при пустом снимке',
    );
  }
  assert.ok(
    !/WriteRegStr HKLM "\$\{UNINST_KEY\}" "DisplayVersion" "\$PrevDisplayVersion"\n\s+WriteRegStr HKLM "\$\{UNINST_KEY\}" "Publisher"/.test(
      text,
    ),
    'откат переезда пишет пустую версию безусловно',
  );
}

test('П23RB234: паритет полей отката при пустом снимке', () => {
  const candidates = [
    path.join(__dirname, '..', '..', 'installer.nsi'),
    path.join(__dirname, '..', 'installer.nsi'),
  ];
  const file = candidates.find((p) => fs.existsSync(p));
  assert.ok(file, 'installer.nsi не найден рядом');
  const text = fs.readFileSync(file, 'utf8');
  check(text);
  assert.throws(() => check(text.replace(/П23RB234/g, 'ПXX')));
});

test('П23AC234: права возвращённых файлов нормализуются после возврата (QC 18:59)', () => {
  const candidates = [
    path.join(__dirname, '..', '..', 'installer.nsi'),
    path.join(__dirname, '..', 'installer.nsi'),
  ];
  const text = fs.readFileSync(
    candidates.find((p) => fs.existsSync(p)),
    'utf8',
  );
  const move = text.lastIndexOf('Call MoveBackExtras');
  const reset = text.indexOf('icacls.exe" "$INSTDIR\\*" /reset /T');
  assert.ok(move >= 0 && reset > move, 'нормализация прав не после окончательного возврата');
  assert.ok(text.includes('П23AC234'));
});
