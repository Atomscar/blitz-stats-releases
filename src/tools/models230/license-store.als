// license-store.als — ПФАЗЗ7-230 (2.3.0, усилено A15): Alloy-модель
// лицензии и store (зеркало license-store.qnt). A15: переходы —
// настоящая дизъюнкция действий Quint, а не факты-аксиомы: check
// доказывает сохранение инварианта переходом, а не тавтологию.
// Alloy Analyzer требует Java: ночной CI ставит Java + Alloy jar;
// локально гоняется тем же пином (Temurin 21 + Alloy 6.2.0).
// JS-зеркало — tools/trace-validate230.cjs (исчерпывающий BFS).
module licenseStore

abstract sig KeyState {}
one sig Fresh, Active, Revoked extends KeyState {}

abstract sig TrialState {}
one sig NoTrial, TrialRunning, TrialExpired extends TrialState {}

sig Snapshot {
  keyState: one KeyState,
  seats: one Int,
  trial: one TrialState,
  storeVersion: one Int
}

// Инвариант состояния (зеркало Quint inv, без activations).
pred Inv[s: Snapshot] {
  s.seats >= 0 and s.seats <= 1
  s.keyState = Revoked implies s.seats = 0
  s.keyState = Fresh implies s.seats = 0
  s.keyState = Active implies s.seats = 1
  s.storeVersion >= 1 and s.storeVersion <= 3
}

// Переходы — по одному на действие Quint (init не переход).
pred Activate[a, b: Snapshot] {
  a.keyState = Fresh
  b.keyState = Active and b.seats = 1
  b.trial = a.trial and b.storeVersion = a.storeVersion
}
pred ActivateSecondSeat[a, b: Snapshot] {
  a.keyState = Active and a.seats < 1
  b.keyState = a.keyState and b.seats = a.seats + 1
  b.trial = a.trial and b.storeVersion = a.storeVersion
}
pred Deactivate[a, b: Snapshot] {
  a.keyState = Active and a.seats > 0
  b.keyState = Fresh and b.seats = a.seats - 1
  b.trial = a.trial and b.storeVersion = a.storeVersion
}
pred Revoke[a, b: Snapshot] {
  b.keyState = Revoked and b.seats = 0
  b.trial = a.trial and b.storeVersion = a.storeVersion
}
pred StartTrial[a, b: Snapshot] {
  a.trial = NoTrial
  b.trial = TrialRunning
  b.keyState = a.keyState and b.seats = a.seats
  b.storeVersion = a.storeVersion
}
pred ExpireTrial[a, b: Snapshot] {
  a.trial = TrialRunning
  b.trial = TrialExpired
  b.keyState = a.keyState and b.seats = a.seats
  b.storeVersion = a.storeVersion
}
pred Migrate[a, b: Snapshot] {
  a.storeVersion < 3
  b.storeVersion = a.storeVersion + 1
  b.keyState = a.keyState and b.seats = a.seats and b.trial = a.trial
}

pred Transition[a, b: Snapshot] {
  Activate[a, b] or ActivateSecondSeat[a, b] or Deactivate[a, b]
  or Revoke[a, b] or StartTrial[a, b] or ExpireTrial[a, b]
  or Migrate[a, b]
}

assert NoSeatLeak {
  all a, b: Snapshot | Inv[a] and Transition[a, b] implies Inv[b]
}

assert MonotonicStore {
  // Inv[a] обязателен: без него Alloy берёт storeVersion=7 (край
  // 4-битного Int) и a+1 переполняется — контрпример про Int, не
  // про модель (найдено настоящим Alloy в A15).
  all a, b: Snapshot | Inv[a] and Transition[a, b] implies
    b.storeVersion >= a.storeVersion
    and b.storeVersion <= a.storeVersion + 1
}

assert RevokedAbsorbing {
  all a, b: Snapshot | Inv[a] and a.keyState = Revoked and Transition[a, b]
    implies b.keyState = Revoked and b.seats = 0
}

assert TrialExpiredAbsorbing {
  all a, b: Snapshot | Inv[a] and a.trial = TrialExpired and Transition[a, b]
    implies b.trial = TrialExpired
}

check NoSeatLeak for 6
check MonotonicStore for 6
check RevokedAbsorbing for 6
check TrialExpiredAbsorbing for 6
run Transition for 4
