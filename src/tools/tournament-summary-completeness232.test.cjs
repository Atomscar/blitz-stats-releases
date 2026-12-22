// Детектор QC 22 Dec 2026 21:51 CET: сводка турниров карточки сессии
// не печатает обрезку входа и исключённые спорящие команды как полную.
// Запуск: node --test tools/tournament-summary-completeness232.test.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const Stats230 = require(path.join(__dirname, '..', 'stats230.js'));
const { stats230Html } = require(path.join(__dirname, '..', 'renderer', 'stats230-view.js'));
const card = (rows) => stats230Html({ tournaments: Stats230.tournamentSummary(rows) });
const team = (id, battles, wins, place) => ({ id, name: 'Команда ' + id, battles, wins, place });

test('232 обрезка: 600 команд — карточка называет посчитано из общего числа', () => {
  const rows = Array.from({ length: 600 }, (_, i) => team(i + 1, 10, 5, 2));
  const tour = Stats230.tournamentSummary(rows);
  assert.equal(tour.tournaments, 500);
  assert.equal(tour.total, 600);
  assert.equal(tour.truncated, true);
  const h = card(rows);
  assert.match(h, /команд <b>500<\/b>/);
  assert.match(h, /посчитано по 500 строкам из 600/);
  assert.match(h, /остальные 100 строк в сводку не вошли/);
});

test('232 спорящий дубль: исключённая команда названа числом отдельно', () => {
  const rows = [team(1, 10, 10, 1), team(2, 10, 5, 2), team(2, 12, 5, 2)];
  const tour = Stats230.tournamentSummary(rows);
  assert.equal(tour.tournaments, 1);
  assert.equal(tour.excludedConflicts, 1);
  const h = card(rows);
  assert.match(h, /исключено спорящих команд: 1/);
});

test('232 полная сводка и законный дубль: лишней оговорки нет', () => {
  const one = card([team(1, 10, 5, 2)]);
  assert.match(one, /команд <b>1<\/b>/);
  assert.doesNotMatch(one, /не вошли|исключено спорящих/);
  const dupe = card([team(1, 10, 5, 2), team(1, 10, 5, 2)]);
  assert.match(dupe, /команд <b>1<\/b>/);
  assert.doesNotMatch(dupe, /не вошли|исключено спорящих/);
  assert.equal(
    Stats230.tournamentSummary([team(1, 10, 5, 2), team(1, 10, 5, 2)]).excludedConflicts,
    0,
  );
});
