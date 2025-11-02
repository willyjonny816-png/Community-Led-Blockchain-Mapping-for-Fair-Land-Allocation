(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-PROPOSAL-NOT-FOUND u101)
(define-constant ERR-ALREADY-VOTED u102)
(define-constant ERR-VOTING-CLOSED u103)
(define-constant ERR-INSUFFICIENT-STAKE u104)
(define-constant ERR-INVALID-THRESHOLD u105)
(define-constant ERR-PROPOSAL-EXECUTED u106)
(define-constant ERR-INVALID-VOTE u107)
(define-constant ERR-STAKE-LOCKED u108)
(define-constant ERR-GROUP-NOT-FOUND u109)
(define-constant ERR-INVALID-GROUP-ID u110)
(define-constant ERR-NOT-GROUP-MEMBER u111)
(define-constant ERR-VOTING-POWER-LOW u112)
(define-constant ERR-PROPOSAL-EXPIRED u113)
(define-constant ERR-INVALID-QUORUM u114)
(define-constant ERR-EXECUTION-FAILED u115)
(define-constant ERR-STAKE-NOT-LOCKED u116)
(define-constant ERR-INVALID-DURATION u117)
(define-constant ERR-UNLOCK-TOO-EARLY u118)

(define-data-var next-proposal-id uint u1)
(define-data-var min-stake-amount uint u1000)
(define-data-var default-voting-duration uint u2016)
(define-data-var quorum-percentage uint u51)
(define-data-var execution-delay uint u144)

(define-map proposals
  uint
  {
    title: (string-utf8 128),
    description: (string-utf8 1024),
    proposer: principal,
    group-id: uint,
    start-height: uint,
    end-height: uint,
    votes-for: uint,
    votes-against: uint,
    executed: bool,
    passed: bool,
    execution-tx: (optional (buff 32)),
    proposal-type: (string-ascii 32),
    target-contract: principal,
    function-name: (string-ascii 64),
    parameters: (list 10 (buff 256))
  }
)

(define-map votes
  { proposal-id: uint, voter: principal }
  { vote: bool, weight: uint, timestamp: uint }
)

(define-map stake-locks
  principal
  { locked-amount: uint, unlock-height: uint }
)

(define-map group-members
  { group-id: uint, member: principal }
  { joined-at: uint, stake-amount: uint }
)

(define-map group-voting-power
  uint
  uint
)

(define-read-only (get-proposal (proposal-id uint))
  (map-get? proposals proposal-id)
)

(define-read-only (get-vote (proposal-id uint) (voter principal))
  (map-get? votes { proposal-id: proposal-id, voter: voter })
)

(define-read-only (get-stake-lock (user principal))
  (map-get? stake-locks user)
)

(define-read-only (get-member-info (group-id uint) (member principal))
  (map-get? group-members { group-id: group-id, member: member })
)

(define-read-only (get-group-voting-power (group-id uint))
  (default-to u0 (map-get? group-voting-power group-id))
)

(define-read-only (has-voting-power (user principal) (group-id uint))
  (let ((member-info (get-member-info group-id user)))
    (and (is-some member-info)
         (>= (get stake-amount (unwrap-panic member-info)) (var-get min-stake-amount))))
)

(define-private (validate-proposal-duration (duration uint))
  (if (and (> duration u144) (<= duration u10080))
      (ok true)
      (err ERR-INVALID-DURATION))
)

(define-private (validate-quorum (quorum uint))
  (if (and (>= quorum u1) (<= quorum u100))
      (ok true)
      (err ERR-INVALID-QUORUM))
)

(define-private (calculate-voting-power (user principal) (group-id uint))
  (let ((member (get-member-info group-id user)))
    (if (is-some member)
        (get stake-amount (unwrap-panic member))
        u0))
)

(define-public (create-proposal
  (title (string-utf8 128))
  (description (string-utf8 1024))
  (group-id uint)
  (duration uint)
  (proposal-type (string-ascii 32))
  (target-contract principal)
  (function-name (string-ascii 64))
  (parameters (list 10 (buff 256))))
  (let ((proposal-id (var-get next-proposal-id))
        (caller tx-sender)
        (start-height block-height)
        (end-height (+ block-height duration)))
    (try! (validate-proposal-duration duration))
    (asserts! (has-voting-power caller group-id) (err ERR-VOTING-POWER-LOW))
    (map-set proposals proposal-id
      {
        title: title,
        description: description,
        proposer: caller,
        group-id: group-id,
        start-height: start-height,
        end-height: end-height,
        votes-for: u0,
        votes-against: u0,
        executed: false,
        passed: false,
        execution-tx: none,
        proposal-type: proposal-type,
        target-contract: target-contract,
        function-name: function-name,
        parameters: parameters
      }
    )
    (var-set next-proposal-id (+ proposal-id u1))
    (ok proposal-id))
)

(define-public (vote-on-proposal (proposal-id uint) (vote-for bool))
  (let ((proposal (unwrap! (get-proposal proposal-id) (err ERR-PROPOSAL-NOT-FOUND)))
        (caller tx-sender)
        (group-id (get group-id proposal))
        (voting-power (calculate-voting-power caller group-id))
        (existing-vote (get-vote proposal-id caller)))
    (asserts! (< block-height (get end-height proposal)) (err ERR-VOTING-CLOSED))
    (asserts! (is-none existing-vote) (err ERR-ALREADY-VOTED))
    (asserts! (> voting-power u0) (err ERR-INSUFFICIENT-STAKE))
    (map-set votes
      { proposal-id: proposal-id, voter: caller }
      { vote: vote-for, weight: voting-power, timestamp: block-height }
    )
    (if vote-for
        (map-set proposals proposal-id
          (merge proposal { votes-for: (+ (get votes-for proposal) voting-power) }))
        (map-set proposals proposal-id
          (merge proposal { votes-against: (+ (get votes-against proposal) voting-power) }))
    )
    (ok true))
)

(define-public (execute-proposal (proposal-id uint))
  (let ((proposal (unwrap! (get-proposal proposal-id) (err ERR-PROPOSAL-NOT-FOUND)))
        (total-votes (+ (get votes-for proposal) (get votes-against proposal)))
        (group-power (get-group-voting-power (get group-id proposal)))
        (quorum-needed (/ (* group-power (var-get quorum-percentage)) u100))
        (majority-needed (/ total-votes u2))
        (delay-passed (>= block-height (+ (get end-height proposal) (var-get execution-delay)))))
    (asserts! (not (get executed proposal)) (err ERR-PROPOSAL-EXECUTED))
    (asserts! (>= block-height (get end-height proposal)) (err ERR-VOTING-CLOSED))
    (asserts! delay-passed (err ERR-PROPOSAL-EXPIRED))
    (asserts! (>= total-votes quorum-needed) (err ERR-INVALID-QUORUM))
    (if (and (get votes-for proposal) (> (get votes-for proposal) majority-needed))
        (begin
          (map-set proposals proposal-id
            (merge proposal { executed: true, passed: true }))
          (ok true))
        (begin
          (map-set proposals proposal-id
            (merge proposal { executed: true, passed: false }))
          (ok false))))
)

(define-public (stake-for-governance (group-id uint) (amount uint))
  (let ((caller tx-sender)
        (current-lock (get-stake-lock caller))
        (unlock-height (+ block-height u1440)))
    (asserts! (>= amount (var-get min-stake-amount)) (err ERR-INSUFFICIENT-STAKE))
    (try! (contract-call? 'SP000000000000000000002Q6VF78.token-contract transfer amount caller (as-contract tx-sender) none))
    (match current-lock
      lock (map-set stake-locks caller
             { locked-amount: (+ (get locked-amount lock) amount), unlock-height: unlock-height })
      (map-set stake-locks caller
             { locked-amount: amount, unlock-height: unlock-height }))
    (let ((member (get-member-info group-id caller)))
      (match member
        m (map-set group-members { group-id: group-id, member: caller }
                (merge m { stake-amount: (+ (get stake-amount m) amount) }))
        (map-set group-members { group-id: group-id, member: caller }
                { joined-at: block-height, stake-amount: amount })))
    (map-set group-voting-power group-id
      (+ (default-to u0 (map-get? group-voting-power group-id)) amount))
    (ok true))
)

(define-public (unstake-from-governance (group-id uint) (amount uint))
  (let ((caller tx-sender)
        (lock (unwrap! (get-stake-lock caller) (err ERR-STAKE-NOT-LOCKED)))
        (member (unwrap! (get-member-info group-id caller) (err ERR-NOT-GROUP-MEMBER))))
    (asserts! (>= (get locked-amount lock) amount) (err ERR-INSUFFICIENT-STAKE))
    (asserts! (>= block-height (get unlock-height lock)) (err ERR-UNLOCK-TOO-EARLY))
    (map-set stake-locks caller
      { locked-amount: (- (get locked-amount lock) amount), unlock-height: (get unlock-height lock) })
    (map-set group-members { group-id: group-id, member: caller }
      { joined-at: (get joined-at member), stake-amount: (- (get stake-amount member) amount) })
    (map-set group-voting-power group-id
      (- (get-group-voting-power group-id) amount))
    (try! (as-contract (contract-call? 'SP000000000000000000002Q6VF78.token-contract transfer amount tx-sender caller none)))
    (ok true))
)

(define-public (join-group (group-id uint))
  (let ((caller tx-sender))
    (asserts! (is-none (get-member-info group-id caller)) (err ERR-NOT-AUTHORIZED))
    (map-set group-members { group-id: group-id, member: caller }
      { joined-at: block-height, stake-amount: u0 })
    (ok true))
)

(define-public (set-min-stake (new-min uint))
  (begin
    (asserts! (is-eq tx-sender (contract-call? .authority get-admin)) (err ERR-NOT-AUTHORIZED))
    (var-set min-stake-amount new-min)
    (ok true))
)

(define-public (set-quorum (new-quorum uint))
  (begin
    (asserts! (is-eq tx-sender (contract-call? .authority get-admin)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-quorum new-quorum))
    (var-set quorum-percentage new-quorum)
    (ok true))
)

(define-public (emergency-stop-proposal (proposal-id uint))
  (let ((proposal (unwrap! (get-proposal proposal-id) (err ERR-PROPOSAL-NOT-FOUND))))
    (asserts! (is-eq tx-sender (contract-call? .authority get-admin)) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (get executed proposal)) (err ERR-PROPOSAL-EXECUTED))
    (map-set proposals proposal-id
      (merge proposal { executed: true, passed: false }))
    (ok true))
)