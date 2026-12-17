// license-store.qnt — ПФАЗЗ7-230 (2.3.0): Quint-модель лицензии и
// store. Инварианты: один ключ — не более одного активного seat;
// отозванный ключ не активируется; trial не продлевается повторным
// стартом; store-версия только растёт (миграции одноразовые).
// Проверка: quint typecheck + quint run --invariant=inv (пин
// @informalsystems/quint 0.35.0, ночной CI / локально).
module licenseStore {
  type KeyState = | Fresh | Active | Revoked
  type TrialState = | NoTrial | TrialRunning | TrialExpired

  var keyState: KeyState
  var seats: int
  var trial: TrialState
  var storeVersion: int
  var activations: int

  action init = all {
    keyState' = Fresh,
    seats' = 0,
    trial' = NoTrial,
    storeVersion' = 1,
    activations' = 0,
  }

  action activate = all {
    keyState == Fresh,
    keyState' = Active,
    seats' = 1,
    activations' = activations + 1,
    trial' = trial,
    storeVersion' = storeVersion,
  }

  action activateSecondSeat = all {
    keyState == Active,
    seats < 1,
    seats' = seats + 1,
    keyState' = keyState,
    activations' = activations + 1,
    trial' = trial,
    storeVersion' = storeVersion,
  }

  action deactivate = all {
    keyState == Active,
    seats > 0,
    seats' = seats - 1,
    keyState' = Fresh,
    activations' = activations,
    trial' = trial,
    storeVersion' = storeVersion,
  }

  action revoke = all {
    keyState' = Revoked,
    seats' = 0,
    activations' = activations,
    trial' = trial,
    storeVersion' = storeVersion,
  }

  action startTrial = all {
    trial == NoTrial,
    trial' = TrialRunning,
    keyState' = keyState,
    seats' = seats,
    activations' = activations,
    storeVersion' = storeVersion,
  }

  action expireTrial = all {
    trial == TrialRunning,
    trial' = TrialExpired,
    keyState' = keyState,
    seats' = seats,
    activations' = activations,
    storeVersion' = storeVersion,
  }

  action migrate = all {
    storeVersion < 3,
    storeVersion' = storeVersion + 1,
    keyState' = keyState,
    seats' = seats,
    trial' = trial,
    activations' = activations,
  }

  action step = any {
    activate,
    activateSecondSeat,
    deactivate,
    revoke,
    startTrial,
    expireTrial,
    migrate,
  }

  // A15: инвариант усилен — Active ровно с одним seat (не «0 или 1»),
  // активации только при Active/после неё (activations>0 не бывает
  // у никогда не активированного Fresh без истории: deactivate
  // оставляет activations, поэтому Fresh+activations легален).
  val inv =
    seats >= 0 and seats <= 1
    and (keyState == Revoked implies seats == 0)
    and (keyState == Fresh implies seats == 0)
    and (keyState == Active implies seats == 1)
    and storeVersion >= 1 and storeVersion <= 3
    and activations >= 0
}
