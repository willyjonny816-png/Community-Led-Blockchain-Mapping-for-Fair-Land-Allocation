(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-PARCEL-ID u101)
(define-constant ERR-INVALID-GIS-HASH u102)
(define-constant ERR-INVALID-LOCATION u103)
(define-constant ERR-INVALID-AREA u104)
(define-constant ERR-INVALID-PARCEL-TYPE u105)
(define-constant ERR-PARCEL-ALREADY-EXISTS u106)
(define-constant ERR-PARCEL-NOT-FOUND u107)
(define-constant ERR-INVALID-TIMESTAMP u108)
(define-constant ERR-AUTHORITY-NOT-VERIFIED u109)
(define-constant ERR-INVALID-OWNER u110)
(define-constant ERR-INVALID-STATUS u111)
(define-constant ERR-UPDATE-NOT-ALLOWED u112)
(define-constant ERR-INVALID-UPDATE-PARAM u113)
(define-constant ERR-MAX-PARCELS-EXCEEDED u114)
(define-constant ERR-INVALID-CURRENCY u115)
(define-constant ERR-INVALID-DESCRIPTION u116)
(define-constant ERR-INVALID-TRANSFER u117)
(define-constant ERR-INVALID-ALLOCATION u118)
(define-constant ERR-INVALID-VERIFICATION u119)
(define-constant ERR-INVALID-HISTORY-ENTRY u120)

(define-data-var next-parcel-id uint u0)
(define-data-var max-parcels uint u1000000)
(define-data-var registration-fee uint u500)
(define-data-var authority-contract (optional principal) none)

(define-map parcels
  uint
  {
    owner: principal,
    gis-hash: (string-ascii 64),
    location: { lat: int, lon: int },
    area: uint,
    parcel-type: (string-ascii 50),
    description: (string-utf8 256),
    currency: (string-ascii 20),
    status: (string-ascii 20),
    allocated: bool,
    timestamp: uint,
    creator: principal
  }
)

(define-map parcels-by-hash
  (string-ascii 64)
  uint)

(define-map parcel-updates
  uint
  {
    update-owner: principal,
    update-gis-hash: (string-ascii 64),
    update-location: { lat: int, lon: int },
    update-timestamp: uint,
    updater: principal
  }
)

(define-map parcel-history
  uint
  (list 50 { event: (string-ascii 50), timestamp: uint, actor: principal })
)

(define-read-only (get-parcel (id uint))
  (map-get? parcels id)
)

(define-read-only (get-parcel-updates (id uint))
  (map-get? parcel-updates id)
)

(define-read-only (get-parcel-history (id uint))
  (default-to (list) (map-get? parcel-history id))
)

(define-read-only (is-parcel-registered (gis-hash (string-ascii 64)))
  (is-some (map-get? parcels-by-hash gis-hash))
)

(define-private (validate-parcel-id (id uint))
  (if (> id u0)
      (ok true)
      (err ERR-INVALID-PARCEL-ID))
)

(define-private (validate-gis-hash (hash (string-ascii 64)))
  (if (and (> (len hash) u0) (<= (len hash) u64))
      (ok true)
      (err ERR-INVALID-GIS-HASH))
)

(define-private (validate-location (loc { lat: int, lon: int }))
  (if (and (>= (get lat loc) -90) (<= (get lat loc) 90) (>= (get lon loc) -180) (<= (get lon loc) 180))
      (ok true)
      (err ERR-INVALID-LOCATION))
)

(define-private (validate-area (area uint))
  (if (> area u0)
      (ok true)
      (err ERR-INVALID-AREA))
)

(define-private (validate-parcel-type (ptype (string-ascii 50)))
  (if (or (is-eq ptype "agricultural") (is-eq ptype "residential") (is-eq ptype "commercial") (is-eq ptype "industrial"))
      (ok true)
      (err ERR-INVALID-PARCEL-TYPE))
)

(define-private (validate-description (desc (string-utf8 256)))
  (if (<= (len desc) u256)
      (ok true)
      (err ERR-INVALID-DESCRIPTION))
)

(define-private (validate-currency (cur (string-ascii 20)))
  (if (or (is-eq cur "STX") (is-eq cur "USD") (is-eq cur "BTC"))
      (ok true)
      (err ERR-INVALID-CURRENCY))
)

(define-private (validate-status (stat (string-ascii 20)))
  (if (or (is-eq stat "active") (is-eq stat "pending") (is-eq stat "disputed"))
      (ok true)
      (err ERR-INVALID-STATUS))
)

(define-private (validate-owner (owner principal))
  (if (not (is-eq owner tx-sender))
      (ok true)
      (err ERR-INVALID-OWNER))
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
      (ok true)
      (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78))
      (ok true)
      (err ERR-NOT-AUTHORIZED))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-max-parcels (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-INVALID_UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set max-parcels new-max)
    (ok true)
  )
)

(define-public (set-registration-fee (new-fee uint))
  (begin
    (asserts! (>= new-fee u0) (err ERR-INVALID_UPDATE-PARAM))
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set registration-fee new-fee)
    (ok true)
  )
)

(define-public (register-parcel
  (gis-hash (string-ascii 64))
  (location { lat: int, lon: int })
  (area uint)
  (parcel-type (string-ascii 50))
  (description (string-utf8 256))
  (currency (string-ascii 20))
  (status (string-ascii 20))
)
  (let (
        (next-id (+ (var-get next-parcel-id) u1))
        (current-max (var-get max-parcels))
        (authority (var-get authority-contract))
      )
    (asserts! (< (var-get next-parcel-id) current-max) (err ERR-MAX-PARCELS-EXCEEDED))
    (try! (validate-gis-hash gis-hash))
    (try! (validate-location location))
    (try! (validate-area area))
    (try! (validate-parcel-type parcel-type))
    (try! (validate-description description))
    (try! (validate-currency currency))
    (try! (validate-status status))
    (asserts! (is-none (map-get? parcels-by-hash gis-hash)) (err ERR-PARCEL-ALREADY-EXISTS))
    (let ((authority-recipient (unwrap! authority (err ERR-AUTHORITY-NOT-VERIFIED))))
      (try! (stx-transfer? (var-get registration-fee) tx-sender authority-recipient))
    )
    (map-set parcels next-id
      {
        owner: tx-sender,
        gis-hash: gis-hash,
        location: location,
        area: area,
        parcel-type: parcel-type,
        description: description,
        currency: currency,
        status: status,
        allocated: false,
        timestamp: block-height,
        creator: tx-sender
      }
    )
    (map-set parcels-by-hash gis-hash next-id)
    (var-set next-parcel-id next-id)
    (map-set parcel-history next-id
      (list { event: "registered", timestamp: block-height, actor: tx-sender })
    )
    (print { event: "parcel-registered", id: next-id })
    (ok next-id)
  )
)

(define-public (update-parcel
  (parcel-id uint)
  (update-gis-hash (string-ascii 64))
  (update-location { lat: int, lon: int })
)
  (let ((parcel (map-get? parcels parcel-id)))
    (match parcel
      p
        (begin
          (asserts! (is-eq (get owner p) tx-sender) (err ERR-NOT-AUTHORIZED))
          (try! (validate-gis-hash update-gis-hash))
          (try! (validate-location update-location))
          (let ((existing (map-get? parcels-by-hash update-gis-hash)))
            (match existing
              existing-id
                (asserts! (is-eq existing-id parcel-id) (err ERR-PARCEL-ALREADY-EXISTS))
              (ok true)
            )
          )
          (let ((old-hash (get gis-hash p)))
            (if (is-eq old-hash update-gis-hash)
                (ok true)
                (begin
                  (map-delete parcels-by-hash old-hash)
                  (map-set parcels-by-hash update-gis-hash parcel-id)
                  (ok true)
                )
            )
          )
          (map-set parcels parcel-id
            (merge p {
              gis-hash: update-gis-hash,
              location: update-location,
              timestamp: block-height
            })
          )
          (map-set parcel-updates parcel-id
            {
              update-owner: (get owner p),
              update-gis-hash: update-gis-hash,
              update-location: update-location,
              update-timestamp: block-height,
              updater: tx-sender
            }
          )
          (map-set parcel-history parcel-id
            (append (get-parcel-history parcel-id) { event: "updated", timestamp: block-height, actor: tx-sender })
          )
          (print { event: "parcel-updated", id: parcel-id })
          (ok true)
        )
      (err ERR-PARCEL-NOT-FOUND)
    )
  )
)

(define-public (allocate-parcel (parcel-id uint) (new-owner principal))
  (let ((parcel (unwrap! (map-get? parcels parcel-id) (err ERR-PARCEL-NOT-FOUND))))
    (asserts! (or (is-eq tx-sender (get owner parcel)) (contract-call? .community-governance has-vote-power tx-sender)) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (get allocated parcel)) (err ERR-INVALID-ALLOCATION))
    (try! (validate-owner new-owner))
    (map-set parcels parcel-id
      (merge parcel { owner: new-owner, allocated: true, timestamp: block-height })
    )
    (map-set parcel-history parcel-id
      (append (get-parcel-history parcel-id) { event: "allocated", timestamp: block-height, actor: tx-sender })
    )
    (print { event: "parcel-allocated", id: parcel-id, new-owner: new-owner })
    (ok true)
  )
)

(define-public (transfer-parcel (parcel-id uint) (new-owner principal))
  (let ((parcel (unwrap! (map-get? parcels parcel-id) (err ERR-PARCEL-NOT-FOUND))))
    (asserts! (is-eq tx-sender (get owner parcel)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-owner new-owner))
    (map-set parcels parcel-id
      (merge parcel { owner: new-owner, timestamp: block-height })
    )
    (map-set parcel-history parcel-id
      (append (get-parcel-history parcel-id) { event: "transferred", timestamp: block-height, actor: tx-sender })
    )
    (print { event: "parcel-transferred", id: parcel-id, new-owner: new-owner })
    (ok true)
  )
)

(define-public (verify-parcel (parcel-id uint) (verification-event (string-ascii 50)))
  (let ((parcel (unwrap! (map-get? parcels parcel-id) (err ERR-PARCEL-NOT-FOUND))))
    (asserts! (contract-call? .oracle-integration is-valid-gis (get gis-hash parcel)) (err ERR-INVALID-VERIFICATION))
    (map-set parcels parcel-id
      (merge parcel { status: "verified", timestamp: block-height })
    )
    (map-set parcel-history parcel-id
      (append (get-parcel-history parcel-id) { event: verification-event, timestamp: block-height, actor: tx-sender })
    )
    (print { event: "parcel-verified", id: parcel-id })
    (ok true)
  )
)

(define-public (add-history-entry (parcel-id uint) (event (string-ascii 50)))
  (let ((parcel (unwrap! (map-get? parcels parcel-id) (err ERR-PARCEL-NOT-FOUND))))
    (asserts! (is-eq tx-sender (get owner parcel)) (err ERR-NOT-AUTHORIZED))
    (asserts! (> (len event) u0) (err ERR-INVALID-HISTORY-ENTRY))
    (let ((current-history (get-parcel-history parcel-id)))
      (asserts! (< (len current-history) u50) (err ERR-INVALID-HISTORY-ENTRY))
      (map-set parcel-history parcel-id
        (append current-history { event: event, timestamp: block-height, actor: tx-sender })
      )
    )
    (ok true)
  )
)

(define-public (get-parcel-count)
  (ok (var-get next-parcel-id))
)

(define-public (check-parcel-existence (gis-hash (string-ascii 64)))
  (ok (is-parcel-registered gis-hash))
)