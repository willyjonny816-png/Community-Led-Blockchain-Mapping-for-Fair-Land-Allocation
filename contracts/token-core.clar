(define-constant CONTRACT-OWNER tx-sender)
(define-constant TOTAL-SUPPLY (* u1000000000 u100000000))
(define-constant ERR-NOT-AUTHORIZED (err u100))
(define-constant ERR-INSUFFICIENT-BALANCE (err u101))
(define-constant ERR-TRANSFER-FAILED (err u102))
(define-constant ERR-MINT-NOT-ALLOWED (err u103))
(define-constant ERR-BURN-NOT-ALLOWED (err u104))
(define-constant ERR-PAUSED (err u105))
(define-constant ERR-ALREADY-PAUSED (err u106))
(define-constant ERR-NOT-PAUSED (err u107))
(define-constant ERR-INVALID-AMOUNT (err u108))
(define-constant ERR-MAX-SUPPLY-EXCEEDED (err u109))
(define-constant ERR-STAKE-LOCKED (err u110))
(define-constant ERR-INSUFFICIENT-STAKE (err u111))
(define-constant ERR-STAKE-PERIOD-ACTIVE (err u112))
(define-constant ERR-INVALID-UNLOCK-HEIGHT (err u113))

(define-fungible-token terra-token TOTAL-SUPPLY)

(define-data-var paused bool false)
(define-data-var minter principal CONTRACT-OWNER)
(define-data-var last-mint-height uint u0)

(define-map balances principal uint)
(define-map allowances { owner: principal, spender: principal } uint)

(define-map stakes
  { staker: principal, lock-height: uint }
  { amount: uint, unlock-height: uint, reward-rate: uint }
)

(define-read-only (get-total-supply)
  (ok (ft-get-supply terra-token))
)

(define-read-only (get-balance (account principal))
  (ok (default-to u0 (map-get? balances account)))
)

(define-read-only (get-allowance (owner principal) (spender principal))
  (ok (default-to u0 (map-get? allowances { owner: owner, spender: spender })))
)

(define-read-only (is-paused)
  (ok (var-get paused))
)

(define-read-only (get-minter)
  (ok (var-get minter))
)

(define-read-only (get-stake (staker principal) (lock-height uint))
  (map-get? stakes { staker: staker, lock-height: lock-height })
)

(define-private (transfer-internal (amount uint) (sender principal) (recipient principal))
  (let (
    (sender-bal (get-balance sender))
    (recipient-bal (get-balance recipient))
  )
    (asserts! (>= sender-bal amount) ERR-INSUFFICIENT-BALANCE)
    (asserts! (not (var-get paused)) ERR-PAUSED)
    (map-set balances sender (- sender-bal amount))
    (map-set balances recipient (+ recipient-bal amount))
    (ok true)
  )
)

(define-public (transfer (amount uint) (sender principal) (recipient principal) (memo (optional (buff 34))))
  (begin
    (asserts! (is-eq tx-sender sender) ERR-NOT-AUTHORIZED)
    (try! (transfer-internal amount sender recipient))
    (match memo data (print { event: "transfer-memo", memo: data }) (ok true))
    (ok true)
  )
)

(define-public (approve (spender principal) (amount uint))
  (begin
    (asserts! (not (var-get paused)) ERR-PAUSED)
    (map-set allowances { owner: tx-sender, spender: spender } amount)
    (ok true)
  )
)

(define-public (transfer-from (owner principal) (spender principal) (amount uint))
  (let (
    (allowance (get-allowance owner spender))
    (owner-bal (get-balance owner))
  )
    (asserts! (is-eq tx-sender spender) ERR-NOT-AUTHORIZED)
    (asserts! (>= allowance amount) ERR-INSUFFICIENT-BALANCE)
    (asserts! (>= owner-bal amount) ERR-INSUFFICIENT-BALANCE)
    (asserts! (not (var-get paused)) ERR-PAUSED)
    (map-set allowances { owner: owner, spender: spender } (- allowance amount))
    (try! (transfer-internal amount owner tx-sender))
    (ok true)
  )
)

(define-public (mint (amount uint) (recipient principal))
  (begin
    (asserts! (is-eq tx-sender (var-get minter)) ERR-NOT-AUTHORIZED)
    (asserts! (not (var-get paused)) ERR-PAUSED)
    (asserts! (> amount u0) ERR-INVALID-AMOUNT)
    (let ((current-supply (ft-get-supply terra-token)))
      (asserts! (<= (+ current-supply amount) TOTAL-SUPPLY) ERR-MAX-SUPPLY-EXCEEDED)
    )
    (try! (ft-mint? terra-token amount recipient))
    (map-set balances recipient (+ (get-balance recipient) amount))
    (var-set last-mint-height block-height)
    (ok true)
  )
)

(define-public (burn (amount uint))
  (let ((sender-bal (get-balance tx-sender)))
    (asserts! (>= sender-bal amount) ERR-INSUFFICIENT-BALANCE)
    (asserts! (not (var-get paused)) ERR-PAUSED)
    (try! (ft-burn? terra-token amount tx-sender))
    (map-set balances tx-sender (- sender-bal amount))
    (ok true)
  )
)

(define-public (pause)
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) ERR-NOT-AUTHORIZED)
    (asserts! (not (var-get paused)) ERR-ALREADY-PAUSED)
    (var-set paused true)
    (ok true)
  )
)

(define-public (unpause)
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) ERR-NOT-AUTHORIZED)
    (asserts! (var-get paused) ERR-NOT-PAUSED)
    (var-set paused false)
    (ok true)
  )
)

(define-public (set-minter (new-minter principal))
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) ERR-NOT-AUTHORIZED)
    (var-set minter new-minter)
    (ok true)
  )
)

(define-public (stake (amount uint) (lock-period uint))
  (let (
    (sender tx-sender)
    (sender-bal (get-balance sender))
    (lock-height block-height)
    (unlock-height (+ block-height lock-period))
    (reward-rate (if (>= lock-period u52560) u15 (if (>= lock-period u26280) u10 u5)))
  )
    (asserts! (>= sender-bal amount) ERR-INSUFFICIENT-BALANCE)
    (asserts! (> amount u0) ERR-INVALID-AMOUNT)
    (asserts! (>= lock-period u1440) ERR-INVALID-AMOUNT)
    (asserts! (not (var-get paused)) ERR-PAUSED)
    (map-set balances sender (- sender-bal amount))
    (map-set stakes
      { staker: sender, lock-height: lock-height }
      { amount: amount, unlock-height: unlock-height, reward-rate: reward-rate }
    )
    (ok true)
  )
)

(define-public (unstake (lock-height uint))
  (let (
    (stake-opt (get-stake tx-sender lock-height))
    (stake (unwrap! stake-opt ERR-STAKE-PERIOD-ACTIVE))
    (current-height block-height)
  )
    (asserts! (>= current-height (get unlock-height stake)) ERR-STAKE-LOCKED)
    (let (
      (amount (get amount stake))
      (reward-rate (get reward-rate stake))
      (locked-blocks (- current-height lock-height))
      (reward (/ (* amount reward-rate locked-blocks) u100 u52560))
      (total (+ amount reward))
    )
      (map-delete stakes { staker: tx-sender, lock-height: lock-height })
      (map-set balances tx-sender (+ (get-balance tx-sender) total))
      (ok total)
    )
  )
)

(define-public (emergency-withdraw)
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) ERR-NOT-AUTHORIZED)
    (let ((owner-bal (get-balance CONTRACT-OWNER)))
      (asserts! (> owner-bal u0) ERR-INSUFFICIENT-BALANCE)
      (map-set balances CONTRACT-OWNER u0)
      (try! (ft-mint? terra-token owner-bal CONTRACT-OWNER))
      (ok true)
    )
  )
)