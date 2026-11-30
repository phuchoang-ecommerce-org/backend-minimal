# B2 — Expected Load and SQL

## Entry and coverage — 2026-11-29

The B0 baseline gate is met by three valid fresh repeats at frozen R = 5 iterations/s. B1 remains inconclusive. B2 uses the same named disposable PostgreSQL database, synthetic identities, Flyway v2, 2-CPU/2-GiB database quota with no effective swap, and 1-GiB JVM heap. The 300/800-ms p95 and 2-s p99 budgets remain diagnostic hypotheses, not approved release gates.

### Artifact retention

All `docs/benchmark/results/b2-*` evidence remains local through release review and at least until 2026-12-30 00:00 UTC. That date is the earliest expiry **review**, not automatic deletion. Raw data, manifests, analyses, and checksum inventories stay together; deletion requires an explicit authorized disposition after release review, and the review date is extended if release review is still open.

The first B2 R attempt (`b2-run-1-20261129T144941Z-R`) stopped during warm-up when the workload mapped Seller tokens to portions by list position. The API sorts portions by UUID; the wrong owner correctly received 404. This is `BLOCKED` workload setup, not an application defect. After mapping by SellerShop ID, a ten-worker smoke completed 200/200 iterations with zero failed checks. A later R attempt (`b2-run-1-20261129T145330Z-R`) had a manifest created during warm-up; it was safely stopped and is `INCONCLUSIVE` exploratory evidence rather than one of three protocol-valid repeats. PostgreSQL reconciliation after that stop found 130 created orders, 65 cancelled, stock delta 130, and zero portion, line, amount, payment, audit, duplicate-key, or cart mismatches.

The first manifest-valid full R attempt (`b2-run-1-20261129T150205Z-R`) is a measured `FAIL` of the zero-dropped-iteration criterion: 5,099 of 5,100 offered iterations completed and one drop occurred during measurement at 15:12:45 UTC. All 80,047 checks passed and unexpected failures were zero. SQL reconciliation found 509 new orders, 255 cancelled, 254 retained, matching 508-unit stock decrease, and zero persisted mismatches. The 30-VU ceiling was not reached (`vus_max` 11), while 10 preallocated VUs required dynamic allocation. Later raw analysis found 11 VUs refreshing 33 JWTs in 4.285 s around the sole drop; the earlier generator-allocation explanation is therefore unproven and confounded by renewal. The next calibration kept R=5 and fixed both preallocated and maximum VUs at 30. No 2R stage followed the failed R.

The 120-second `b2-cal-r5-vu30-20261129T152122Z` calibration completed 601 iterations at R=5 with 30 preallocated/maximum VUs, zero drops, zero failed checks, and zero unexpected outcomes. These VU controls are frozen for the next three independent repeats; the calibration is a setup check, not a sustained-load result.

During the first calibrated R repeat, a transient tail spike at 15:36:30 UTC aligned with Hikari reporting 10 active connections, 19 pending requests, and a 1.043-second maximum connection acquisition. App CPU sampled 27.9% and GC pause maximum was 7 ms at that point; pending returned to zero by 15:36:45. This is evidence of a brief pool queue, not proof of its underlying SQL or lock cause. The subsequent read-only PostgreSQL activity snapshot at 15:38:28 showed ten idle sessions and no lock wait; it cannot explain the earlier event. The R health review must account for this signal before any 2R run.

A read-only PostgreSQL sampler was added late in that R window (15:39:03–15:40:58 UTC): 24 five-second samples found at most one active session, two idle-in-transaction sessions, and zero lock-wait sessions. It started after the pool spike, so SQL/lock attribution remains unresolved. The R result is a valid `FAIL` because its eight drops and pool queue preceded the diagnostic sampler. The late instrumentation change limits comparison with other runs; the next repeats start the same sampler before warm-up.

The eight dropped arrivals occurred within 15:36:31–33 UTC while Hikari was at its ten-connection ceiling with 19 pending acquisitions. k6 reached all 30 preallocated VUs; adjacent generator CPU samples were 5–7%, DB CPU 6.6–28%, and pool timeouts remained zero. All 79,944 checks passed, unexpected failure rate was zero, and PostgreSQL reconciliation found 509 new orders, 255 cancelled/254 retained, matching 508-unit stock delta, and zero mismatches. That auth-mixed R attempt failed; no 2R followed it.

The first full-window PostgreSQL-sampler repeat (`b2-run-2-20261129T154953Z-R`) is also a valid measured `FAIL`: 14 dropped arrivals at 16:01:32–35 UTC, 4,486 completed measured iterations, 79,875/79,875 checks passed, and zero unexpected responses. The 900-second window had 60 complete resource samples and 180 five-second PostgreSQL samples. At 16:01:30, PostgreSQL saw all ten pool sessions idle in open transactions (oldest 0.889 s), with zero active queries or sampled lock waits. In the adjacent 15-second Actuator interval, cumulative connection acquisition time rose 122.45 s, maximum acquisition reached 1.552 s, and HTTP maximum reached 3.116 s. Actuator's sampled pool active maximum of six and pending maximum of zero missed this shorter event; they do not establish zero pool pressure. Host CPU median/max were 84.6%/93.8% (13 of 60 samples at least 90%); DB CPU maximum was 194.1% of a two-CPU quota. A 20-second raw window showed latency across 25 operation types, including public reads. This supports a transient connection-pool exhaustion observation, while the reason connections stayed in open transactions remains unresolved. No five-second sample showed a PostgreSQL lock wait; sub-five-second waits and Java scheduling remain unmeasured. Tiny negative idle-transaction ages in other samples are `now()` timestamp artifacts and are retained unchanged in raw data. PostgreSQL reconciliation found 508 new orders, 254 cancelled/254 retained, stock delta 508, and zero persisted mismatches. That auth-mixed R attempt failed; no 2R followed it.

Raw timing revealed a workload artifact: all 30 VUs renewed Member and both Seller JWTs inside their arrival-rate iterations within 8.242 s in the first calibrated R and 8.287 s in the full-sampler R, adding 90 login requests in each burst. All eight and all 14 respective dropped arrivals fell within those renewal windows; maximum auth request times were 1.756 s and 2.436 s. The `FAIL` classifications remain true for the executed auth-mixed workload, but steady 70/20/10 business capacity is `INCONCLUSIVE` from these rows. Renewal requests were tagged outside business latency trends, yet they occupied VUs and server capacity. The corrected cohort uses staggered renewal, reports auth separately, and has fresh manifests/hashes; causal attribution requires that comparison.

A third full R (`b2-run-3-20261129T162038Z-R`) completed under the same synchronized-renewal workload. Its 30 VUs again made 90 logins within 7.622 s at 16:31:30–38 UTC, and all ten dropped arrivals were inside that window. At 16:31:33, PostgreSQL sampled all ten sessions idle in transaction (oldest 0.852 s), zero lock waits; Actuator at 16:31:35.9 sampled active 10/pending 19, with connection-acquisition cumulative time rising 95.9 s and maximum acquisition 0.89 s. The full 900 s had 60 private samples and 180 PostgreSQL activity samples; 79,927 checks passed, unexpected responses were zero, and guarded SQL reconciled 509 created orders, 255 cancelled/254 retained, stock delta 508, and zero mismatches. It is a valid `FAIL` of the executed auth-mixed workload and remains excluded from corrected business-capacity repeats; no 2R followed that auth-mixed attempt.

The revised B2 script schedules each VU's one-time JWT renewal at 450 + 8 × (VU ID − 1) seconds after setup, before the 900-second token expiry, and still tags login requests outside business latency trends. The renewal occupies the invoking VU and backend during measurement, so auth request count and timing remain part of capacity interpretation. A ten-VU smoke (`b2-smoke-stagger-20261129T164143Z`) passed 200/200 iterations, 3,140/3,140 checks, zero drops, and 20-order SQL reconciliation with stock delta 20 and zero mismatches. A separate 180-second calibration (`b2-cal-stagger-20261129T164345Z`) used accelerated 15 + 3 × (VU ID − 1) thresholds: 901 iterations, 14,147/14,147 checks, zero drops, 30 refresh events/90 auth requests spread over 87.96 s, and 90-order SQL reconciliation with zero mismatches. These are setup checks, not 15-minute capacity results. The corrected three-repeat cohort uses the frozen production-shaped 450/8 schedule.

Corrected repeat1 R (`b2-run-corrected-1-20261129T165016Z-R`) passed its full 900-second gate: 4,500/4,500 measured iterations, no drops, failed checks, or unexpected responses, 50.25 business requests/s, and 510 new orders across warm-up plus measurement. SQL found 255 cancelled/255 retained, stock delta510, and zero mismatches. The 30 VUs renewed 90 auth requests over 227.083 s, at most 27 in any 60 s; 60 private and 180 PostgreSQL samples were continuous, pool pending/timeout and sampled lock waits were zero, host CPU median81.0% and DB CPU max83.7% of its two-CPU quota. Manual R health review permitted the same-fixture 2R stage.

Corrected repeat1 2R (`b2-run-corrected-1-20261129T170954Z-2R`) failed the zero-drop criterion: 8,997/9,000 measured iterations and three drops at 17:21:44 UTC, with zero failed checks or unexpected responses. Only three staggered refresh events/nine auth requests occurred in the surrounding 25 s. Five-second PostgreSQL activity saw eight idle-in-transaction connections and zero sampled lock waits; Hikari sampled ten active connections, later pending maximum15, and connection-acquisition cumulative time rose 49.4 s in the event interval. Host CPU median97.5% (all 60 private samples at least 90%), DB CPU maximum159.2% of its two-CPU quota, generator CPU maximum74.9%, and pool timeouts zero. Guarded SQL reconciled 1,019 new 2R orders (510 cancelled/509 retained), stage stock delta1,018 after subtracting the independently captured pre-2R delta510, and zero mismatches. The 2R result is a valid measured `FAIL` at this host/control set; the exact limiting code/SQL cause remains unproven, and repeatability requires the remaining fresh repeats. The post-2R cleanup observation is reported below.

Corrected repeat1 post-2R recovery (`b2-recovery-corrected-1-20261129T172512Z`) started 24.583 s after the measured 2R endpoint and observed 303.016 elapsed seconds with 18 resource and 20 private-metric samples. Cleanup checks `PASS`: zero sampled stranded transactions, blocked sessions, pool active/pending connections or timeouts; final SQL found 0 active, 0 stranded, 0 lock-wait, 10 idle sessions. Host CPU median was 31.7%, DB CPU maximum12.49%, and app CPU maximum0.61%. Full recovery is `INCONCLUSIVE` because no business traffic measured return of R latency or throughput; app memory percentage was unavailable. This is measured pool/resource/transaction cleanup, with no precise API time-to-baseline claim.

Corrected repeat2 R (`b2-run-corrected-2-20261129T173935Z-R`) passed its full 900-second gate on a freshly recreated synthetic fixture: 4,501 measured iterations, zero drops, failed checks, or unexpected responses; 50.262 business requests/s and all-request p99 99.020 ms. The timestamp boundary included one extra arrival in the nominal 4,500-iteration schedule; this is scheduling at the stage edge, not evidence of capacity above offered R=5. SQL found 510 created orders including warm-up, 255 cancelled/255 retained, stock delta510, and zero persisted mismatches. Sixty resource/private samples and 180 measured PostgreSQL samples were continuous; host CPU median83.84%/max90.91% (two samples at least90%), DB CPU max90.69% of its two-CPU quota, generator CPU max73.6%, pool active max5/pending0/timeouts0, and sampled PostgreSQL lock waits0. Auth renewal was 30 events/90 requests over233.941 s, at most27 requests in any60 s. No 2R followed because corrected repeat1 had already measured shared-host saturation at 2R.

Artifact hygiene correction after repeat2: k6's original summary writer included setup data containing synthetic actor JWTs and passwords. The executor removed `setup_data` from all 17 B2 summaries, restricted all B2 result files to mode `0600`, scanned all B2 result artifacts for credential keys and JWT-shaped strings without printing values, and regenerated/verified affected SHA-256 checksum manifests. Raw measurements and immutable `manifest-pre-run.yaml` launch copies remained unchanged; final `manifest.yaml` files received clearly timestamped post-run retention addenda. Corrected R2's validity gate still passed on the sanitized summary. The next run's script and runner hashes differ only because the summary writer now omits setup data and the runner sets umask `077`; the auditor reconstructed prior hashes and confirmed the business workload code is otherwise unchanged.

Eleven early B2 setup, smoke, calibration, or exploratory directories had no checksum manifest at execution time. Each now has an `integrity-note.txt` and a post-hoc SHA-256 inventory of extant sanitized files; these inventories verify current bytes only and do not establish pre-run integrity. The corrected measured cohort retains its original pre-run manifests and has refreshed checksums that verify after summary sanitization and analysis backfill.

A separate diagnostic no-business-load cleanup observation (`b2-recovery-2-20261129T161023Z`) began at 16:10:36 UTC, about two minutes after an auth-mixed R ended, and ran for 304.6 elapsed seconds. Its 18 resource and 20 private-metric samples passed continuity checks: zero stranded transactions, blocked sessions, active/pending pool connections, or pool timeouts; final SQL found 0 active, 0 stranded, 0 lock-wait, and 10 idle sessions. DB CPU maximum was 11.4%, app CPU maximum 0.23%, and host CPU median 30.0%. The cleanup checks `PASS`, but full recovery is `INCONCLUSIVE` because the observation did not begin immediately after R, had no business latency/throughput probe, and did not follow 2R. This diagnostic was separate from the corrected cohort's post-2R recovery.

| Attempt | Status | Measurement completed | Drops | Checks failed | Checkout samples | Checkout p95 ms | All-request p99 ms | SQL invariant mismatches |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| b2-run-1-20261129T144941Z-R | BLOCKED | warm-up only | — | — | — | — | — | not reconciled |
| b2-run-1-20261129T145330Z-R | INCONCLUSIVE | 699 partial iterations | 0 | 0 | — | — | — | 0 |
| b2-run-1-20261129T150205Z-R | FAIL | 4,498 measured iterations | 1 | 0 | 449 | 93.491 | 90.766 | 0 |
| b2-run-1-20261129T152544Z-R | FAIL | 4,491 measured iterations | 8 | 0 | 449 | 94.539 | 109.145 | 0 |
| b2-run-2-20261129T154953Z-R | FAIL | 4,486 measured iterations | 14 | 0 | 448 | 144.061 | 220.832 | 0 |
| b2-run-3-20261129T162038Z-R | FAIL | 4,490 measured iterations | 10 | 0 | 449 | 113.638 | 140.813 | 0 |

| Scenario | Coverage in current B2 workload | Separate work still unmeasured |
| --- | --- | --- |
| BM-01 | Categories, unfiltered/category/common/rare/no-result product search, first/next cursors at 20 and 100, product detail; latency, UTF-8 response bytes, nextCursor presence, and page non-overlap measured | Returned-row counts, page-length equality, stable ordering, repeat stability, and next-page cursor continuity `NOT_RUN` |
| BM-03 | Owned cart read, set, remove with fresh versions | Guest merge and stale-version conflict `NOT_RUN` |
| BM-04 | Owned addresses, two-Seller COD checkout, detail, own-order cursor first page | Subsequent own-order cursor page `NOT_RUN` |
| BM-05 | Same-key replay and exact changed-body conflict | Concurrent replay `NOT_RUN` |
| BM-06 | Separate last-unit and adequate-stock scripts prepared | Measured runs `NOT_RUN` |
| BM-07 | Normal cancel, Seller listing, both Seller payment branches | Cancel/payment and two-Seller payment races `NOT_RUN` |
| BM-08 | Owned product read and versioned stock update | Stale update and foreign ownership probes `NOT_RUN` |
| BM-09 | Exact JDBC query plan script prepared | SQL plans and hot-order lock chain `NOT_RUN` |
| BM-10 | 70/20/10 arrival-rate journey, R and conditional 2R | Corrected R repeat 3 `NOT_RUN`; repeat 2 and 3 2R stages withheld after repeat 1 saturation |

All `NOT_RUN` cells remain unmeasured until raw evidence and reconciliation exist. Actual operation request counts differ from iteration mix because journeys contain different numbers of HTTP calls. JWT setup/renewal requests are tagged `auth` and excluded from business timing.

<!-- B2_BYTES_START -->
## BM-01 response payloads and row counts

Response payloads are UTF-8 body bytes from measured requests. Each percentile uses that variant's own response samples. Returned-row counts were not emitted by this workload, so they remain `NOT_RUN`; no-result and cursor assertions alone do not supply a per-request row distribution.

| Run | Stage | Variant | Byte samples | p50 bytes | p95 bytes | p99 bytes | Returned rows |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | R | unfiltered | 3150 | 15089.0 | 15089.0 | 15089.0 | NOT_RUN |
| 1 | R | category filter | 3150 | 15074.0 | 15075.0 | 15075.0 | NOT_RUN |
| 1 | R | common search | 3150 | 15089.0 | 15089.0 | 15089.0 | NOT_RUN |
| 1 | R | rare search | 3150 | 803.0 | 803.0 | 803.0 | NOT_RUN |
| 1 | R | no-result search | 3150 | 46.0 | 46.0 | 46.0 | NOT_RUN |
| 1 | R | first cursor 20 | 3150 | 15089.0 | 15089.0 | 15089.0 | NOT_RUN |
| 1 | R | next cursor 20 | 3150 | 15088.0 | 15088.0 | 15088.0 | NOT_RUN |
| 1 | R | first cursor 100 | 3150 | 74610.0 | 74610.0 | 74610.0 | NOT_RUN |
| 1 | R | next cursor 100 | 3150 | 74608.0 | 74608.0 | 74608.0 | NOT_RUN |
| 1 | R | product detail | 3150 | 741.0 | 742.0 | 742.0 | NOT_RUN |
| 1 | 2R | unfiltered | 6300 | 15089.0 | 15090.0 | 15090.0 | NOT_RUN |
| 1 | 2R | category filter | 6300 | 15075.0 | 15075.0 | 15075.0 | NOT_RUN |
| 1 | 2R | common search | 6300 | 15089.0 | 15090.0 | 15090.0 | NOT_RUN |
| 1 | 2R | rare search | 6300 | 803.0 | 803.0 | 803.0 | NOT_RUN |
| 1 | 2R | no-result search | 6300 | 46.0 | 46.0 | 46.0 | NOT_RUN |
| 1 | 2R | first cursor 20 | 6300 | 15089.0 | 15090.0 | 15090.0 | NOT_RUN |
| 1 | 2R | next cursor 20 | 6300 | 15088.0 | 15088.0 | 15088.0 | NOT_RUN |
| 1 | 2R | first cursor 100 | 6300 | 74609.0 | 74611.0 | 74611.0 | NOT_RUN |
| 1 | 2R | next cursor 100 | 6300 | 74608.0 | 74608.0 | 74608.0 | NOT_RUN |
| 1 | 2R | product detail | 6300 | 742.0 | 742.0 | 742.0 | NOT_RUN |
| 2 | R | unfiltered | 3151 | 15089.0 | 15090.0 | 15090.0 | NOT_RUN |
| 2 | R | category filter | 3151 | 15074.0 | 15074.0 | 15074.0 | NOT_RUN |
| 2 | R | common search | 3151 | 15089.0 | 15090.0 | 15090.0 | NOT_RUN |
| 2 | R | rare search | 3151 | 803.0 | 803.0 | 803.0 | NOT_RUN |
| 2 | R | no-result search | 3151 | 46.0 | 46.0 | 46.0 | NOT_RUN |
| 2 | R | first cursor 20 | 3151 | 15089.0 | 15090.0 | 15090.0 | NOT_RUN |
| 2 | R | next cursor 20 | 3151 | 15088.0 | 15088.0 | 15088.0 | NOT_RUN |
| 2 | R | first cursor 100 | 3151 | 74610.0 | 74611.0 | 74611.0 | NOT_RUN |
| 2 | R | next cursor 100 | 3151 | 74608.0 | 74608.0 | 74608.0 | NOT_RUN |
| 2 | R | product detail | 3151 | 741.0 | 741.0 | 741.0 | NOT_RUN |
| 3 | R | unfiltered | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| 3 | R | category filter | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| 3 | R | common search | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| 3 | R | rare search | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| 3 | R | no-result search | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| 3 | R | first cursor 20 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| 3 | R | next cursor 20 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| 3 | R | first cursor 100 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| 3 | R | next cursor 100 | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
| 3 | R | product detail | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |

## BM-05 changed-body conflict timing

These samples are exact expected 409 responses tagged separately from successful checkout and replay. They use raw HTTP request duration, not a custom operation trend.

| Run | Stage | Expected 409 samples | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- | --- |
| 1 | R | 450 | 15.7 | 30.8 | 48.0 |
| 1 | 2R | 899 | 19.1 | 45.7 | 131.6 |
| 2 | R | 450 | 14.6 | 23.6 | 28.2 |
| 3 | R | NOT_RUN | NOT_RUN | NOT_RUN | NOT_RUN |
<!-- B2_BYTES_END -->

## Repeat manifest

Numeric repeat rows now use the corrected staggered-auth workload. Earlier synchronized-auth attempts remain traceable in the attempt table, archived matrix snapshot, and per-run raw artifacts; they are excluded from corrected business-capacity repeatability.

| Variant | Run | Run ID | Implementation SHA | Script SHA | Fixture seed | Migration | JDK | PostgreSQL | k6 | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| load | 1 | b2-run-corrected-1-20261129T165016Z-R | b23da7ac38db92a407ddea0f225652f46f4c2ab5 | 726446078f15c1ec49bb310160683796e8fa063353807455f0e22ba72a4b2f3e | 20261123 | v2 | 21.0.12.1 | 18.6 | 2.3.0 | PASS |
| load-2R | 1 | b2-run-corrected-1-20261129T170954Z-2R | b23da7ac38db92a407ddea0f225652f46f4c2ab5 | 726446078f15c1ec49bb310160683796e8fa063353807455f0e22ba72a4b2f3e | 20261123 | v2 | 21.0.12.1 | 18.6 | 2.3.0 | FAIL |
| load | 2 | b2-run-corrected-2-20261129T173935Z-R | b23da7ac38db92a407ddea0f225652f46f4c2ab5 | 726446078f15c1ec49bb310160683796e8fa063353807455f0e22ba72a4b2f3e | 20261123 | v2 | 21.0.12.1 | 18.6 | 2.3.0 | PASS |
| load-2R | 2 | — | — | — | — | — | — | — | — | NOT_RUN |
| load | 3 | — | — | — | — | — | — | — | — | NOT_RUN |
| load-2R | 3 | — | — | — | — | — | — | — | — | NOT_RUN |

## Fixture and workload inputs

| Parameter | Unit | Planned | Observed |
| --- | --- | --- | --- |
| Members | count | 1000 | 1000 |
| Sellers | count | 100 | 100 |
| Products | count | 10000 | 10000 |
| Variants | count | 20000 | 20000 |
| Historical orders | count | 50000 | 50000 |
| Order lines | count | 100000 | 100000 |
| Maximum single-cardinality scale | × | 10 | 1 |
| Discovery iteration mix | % | 70 | 70 |
| Cart/read iteration mix | % | 20 | 20 |
| Checkout/lifecycle iteration mix | % | 10 | 10 |
| Frozen R | iterations/s | — | 5 |
| JWT renewal interval | s | <900 | 450–682 threshold by VU; actual first-use time recorded |
| Warm-up excluded | s | >=120 | 120 |

## Load plateaus

| Run | Stage | R multiplier | Duration s | Offered iter/s | Started iter/s | Completed iter/s | Requests/s | Dropped | Preallocated VUs | Max VUs | Read p95 ms | Write p95 ms | All p99 ms | Unexpected % | Expected 409 | Orders/s | Invariant failures | Generator CPU % |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | R | 1 | 900 | 5 | — | 5 | 50.25 | 0 | 30 | 30 | 60.118 | 69.984 | 104.476 | 0 | 450 | 0.5 | 0 | 44.2 |
| 1 | 2R | 2 | 900 | 10 | — | 9.997 | 100.472 | 3 | 30 | 30 | 102.482 | 130.516 | 211.619 | 0 | 899 | 0.999 | 0 | 74.9 |
| 1 | recovery | 0 | 300 | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 2 | R | 1 | 900 | 5 | — | 5.001 | 50.262 | 0 | 30 | 30 | 63.892 | 70.431 | 99.02 | 0 | 450 | 0.5 | 0 | 73.6 |
| 2 | 2R | 2 | 900 | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 2 | recovery | 0 | 300 | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 3 | R | 1 | 900 | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 3 | 2R | 2 | 900 | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |
| 3 | recovery | 0 | 300 | — | — | — | — | — | — | — | — | — | — | — | — | — | — | — |

Repeat 2 and 3 2R stages are `NOT_RUN`: corrected repeat 1 already showed three drops, sampled pool pressure, and 60/60 host CPU samples at least 90% on this shared topology. Their R stages remain planned on fresh disposable fixtures to establish baseline repeatability.

## Per-operation measurements

| Scenario | Operation | Stage | Run | Samples | Offered iter/s | Completed iter/s | p50 ms | p95 ms | p99 ms | Max ms | Success | Expected 409 | Unexpected | Timeout |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| BM-01 | listCategories | R | 1 | 3150 | 3.5 | 3.5 | 7.657 | 15.821 | 47.908 | 637.215 | 3150 | 0 | 0 | 0 |
| BM-01 | listCategories | R | 2 | 3151 | 3.5 | 3.501 | 8.173 | 19.116 | 42.529 | 334.098 | 3151 | 0 | 0 | 0 |
| BM-01 | listCategories | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-01 | listCategories | 2R | 1 | 6300 | 7 | 7 | 9.431 | 33.91 | 109.812 | 447.664 | 6300 | 0 | 0 | 0 |
| BM-01 | listCategories | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-01 | listCategories | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-01 | listProducts | R | 1 | 3150 | 3.5 | 3.5 | 32.748 | 62.639 | 101.768 | 510.186 | 3150 | 0 | 0 | 0 |
| BM-01 | listProducts | R | 2 | 3151 | 3.5 | 3.501 | 35.618 | 66.458 | 99.529 | 264.135 | 3151 | 0 | 0 | 0 |
| BM-01 | listProducts | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-01 | listProducts | 2R | 1 | 6300 | 7 | 7 | 47.252 | 106.041 | 213.429 | 719.839 | 6300 | 0 | 0 | 0 |
| BM-01 | listProducts | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-01 | listProducts | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-01 | getProduct | R | 1 | 3150 | 3.5 | 3.5 | 16.626 | 30.898 | 62.994 | 419.083 | 3150 | 0 | 0 | 0 |
| BM-01 | getProduct | R | 2 | 3151 | 3.5 | 3.501 | 17.413 | 32.945 | 58.62 | 169.977 | 3151 | 0 | 0 | 0 |
| BM-01 | getProduct | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-01 | getProduct | 2R | 1 | 6300 | 7 | 7 | 22.993 | 62.83 | 227.571 | 1002.186 | 6300 | 0 | 0 | 0 |
| BM-01 | getProduct | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-01 | getProduct | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-03 | getOwnCart | R | 1 | 2250 | 2.5 | 2.5 | 13.709 | 25.681 | 59.035 | 230.994 | 2250 | 0 | 0 | 0 |
| BM-03 | getOwnCart | R | 2 | 2250 | 2.5 | 2.5 | 13.642 | 26.044 | 41.409 | 154.75 | 2250 | 0 | 0 | 0 |
| BM-03 | getOwnCart | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-03 | getOwnCart | 2R | 1 | 4495 | 5 | 4.994 | 19.349 | 51.266 | 196.846 | 549.278 | 4495 | 0 | 0 | 0 |
| BM-03 | getOwnCart | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-03 | getOwnCart | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-03 | setCartLine | R | 1 | 1800 | 2 | 2 | 30.69 | 57.107 | 109.667 | 325.496 | 1800 | 0 | 0 | 0 |
| BM-03 | setCartLine | R | 2 | 1800 | 2 | 2 | 29.978 | 55.327 | 98.898 | 617.149 | 1800 | 0 | 0 | 0 |
| BM-03 | setCartLine | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-03 | setCartLine | 2R | 1 | 3596 | 4 | 3.996 | 50.187 | 119.773 | 267.257 | 804.048 | 3596 | 0 | 0 | 0 |
| BM-03 | setCartLine | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-03 | setCartLine | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-03 | removeCartLine | R | 1 | 900 | 1 | 1 | 20.105 | 38.997 | 86.097 | 306.651 | 900 | 0 | 0 | 0 |
| BM-03 | removeCartLine | R | 2 | 900 | 1 | 1 | 20.815 | 39.902 | 66.553 | 486.152 | 900 | 0 | 0 | 0 |
| BM-03 | removeCartLine | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-03 | removeCartLine | 2R | 1 | 1798 | 2 | 1.998 | 33.514 | 78.072 | 194.62 | 515.675 | 1798 | 0 | 0 | 0 |
| BM-03 | removeCartLine | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-03 | removeCartLine | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | listOwnCheckoutAddresses | R | 1 | 450 | 0.5 | 0.5 | 16.476 | 21.773 | 48.589 | 489.246 | 450 | 0 | 0 | 0 |
| BM-04 | listOwnCheckoutAddresses | R | 2 | 450 | 0.5 | 0.5 | 16.232 | 21.386 | 33.34 | 71.18 | 450 | 0 | 0 | 0 |
| BM-04 | listOwnCheckoutAddresses | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | listOwnCheckoutAddresses | 2R | 1 | 899 | 1 | 0.999 | 17.864 | 52.175 | 190.752 | 487.289 | 899 | 0 | 0 | 0 |
| BM-04 | listOwnCheckoutAddresses | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | listOwnCheckoutAddresses | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | placeCodOrder | R | 1 | 450 | 0.5 | 0.5 | 48.429 | 97.004 | 150.308 | 782.022 | 450 | 0 | 0 | 0 |
| BM-04 | placeCodOrder | R | 2 | 450 | 0.5 | 0.5 | 48.675 | 97.789 | 147.405 | 389.041 | 450 | 0 | 0 | 0 |
| BM-04 | placeCodOrder | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | placeCodOrder | 2R | 1 | 899 | 1 | 0.999 | 91.296 | 211.941 | 410.062 | 603.391 | 899 | 0 | 0 | 0 |
| BM-04 | placeCodOrder | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | placeCodOrder | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | getOwnOrder | R | 1 | 450 | 0.5 | 0.5 | 22.035 | 43.437 | 92.341 | 203.013 | 450 | 0 | 0 | 0 |
| BM-04 | getOwnOrder | R | 2 | 450 | 0.5 | 0.5 | 19.596 | 39.313 | 58.025 | 260.407 | 450 | 0 | 0 | 0 |
| BM-04 | getOwnOrder | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | getOwnOrder | 2R | 1 | 899 | 1 | 0.999 | 32.638 | 77.752 | 224.613 | 496.906 | 899 | 0 | 0 | 0 |
| BM-04 | getOwnOrder | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | getOwnOrder | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | listOwnOrders | R | 1 | 450 | 0.5 | 0.5 | 27.883 | 56.621 | 105.545 | 299.661 | 450 | 0 | 0 | 0 |
| BM-04 | listOwnOrders | R | 2 | 450 | 0.5 | 0.5 | 25.783 | 49.37 | 71.817 | 158.777 | 450 | 0 | 0 | 0 |
| BM-04 | listOwnOrders | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | listOwnOrders | 2R | 1 | 899 | 1 | 0.999 | 40.469 | 82.149 | 253.951 | 471.773 | 899 | 0 | 0 | 0 |
| BM-04 | listOwnOrders | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-04 | listOwnOrders | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-07 | cancelUnpaidOrder | R | 1 | 225 | 0.25 | 0.25 | 52.487 | 89.418 | 128.18 | 192.211 | 225 | 0 | 0 | 0 |
| BM-07 | cancelUnpaidOrder | R | 2 | 225 | 0.25 | 0.25 | 48.378 | 83.501 | 103.647 | 140.57 | 225 | 0 | 0 | 0 |
| BM-07 | cancelUnpaidOrder | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-07 | cancelUnpaidOrder | 2R | 1 | 450 | 0.5 | 0.5 | 71.28 | 153.199 | 256.254 | 344.507 | 450 | 0 | 0 | 0 |
| BM-07 | cancelUnpaidOrder | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-07 | cancelUnpaidOrder | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-07 | listOwnSellerOrders | R | 1 | 450 | 0.5 | 0.5 | 49.722 | 95.077 | 173.531 | 269.684 | 450 | 0 | 0 | 0 |
| BM-07 | listOwnSellerOrders | R | 2 | 450 | 0.5 | 0.5 | 50.88 | 98.136 | 190.796 | 318.266 | 450 | 0 | 0 | 0 |
| BM-07 | listOwnSellerOrders | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-07 | listOwnSellerOrders | 2R | 1 | 898 | 1 | 0.998 | 78.523 | 165.801 | 283.286 | 842.318 | 898 | 0 | 0 | 0 |
| BM-07 | listOwnSellerOrders | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-07 | listOwnSellerOrders | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-07 | markOwnOrderPaid | R | 1 | 450 | 0.5 | 0.5 | 52.95 | 100.001 | 140.86 | 244.342 | 450 | 0 | 0 | 0 |
| BM-07 | markOwnOrderPaid | R | 2 | 450 | 0.5 | 0.5 | 52.982 | 97.875 | 138.052 | 157.635 | 450 | 0 | 0 | 0 |
| BM-07 | markOwnOrderPaid | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-07 | markOwnOrderPaid | 2R | 1 | 898 | 1 | 0.998 | 77.293 | 150.332 | 225.398 | 362.157 | 898 | 0 | 0 | 0 |
| BM-07 | markOwnOrderPaid | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-07 | markOwnOrderPaid | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-08 | getOwnProduct | R | 1 | 900 | 1 | 1 | 28.855 | 56.785 | 101.239 | 548.654 | 900 | 0 | 0 | 0 |
| BM-08 | getOwnProduct | R | 2 | 900 | 1 | 1 | 31.38 | 56.629 | 88.932 | 185.981 | 900 | 0 | 0 | 0 |
| BM-08 | getOwnProduct | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-08 | getOwnProduct | 2R | 1 | 1798 | 2 | 1.998 | 49.122 | 119.242 | 254.62 | 629.311 | 1798 | 0 | 0 | 0 |
| BM-08 | getOwnProduct | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-08 | getOwnProduct | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-08 | updateOwnStock | R | 1 | 900 | 1 | 1 | 19.247 | 42.993 | 93.213 | 175.62 | 900 | 0 | 0 | 0 |
| BM-08 | updateOwnStock | R | 2 | 900 | 1 | 1 | 21.787 | 42.291 | 61.969 | 133.13 | 900 | 0 | 0 | 0 |
| BM-08 | updateOwnStock | R | 3 | — | — | — | — | — | — | — | — | — | — | — |
| BM-08 | updateOwnStock | 2R | 1 | 1798 | 2 | 1.998 | 36.503 | 98.36 | 233.84 | 458.298 | 1798 | 0 | 0 | 0 |
| BM-08 | updateOwnStock | 2R | 2 | — | — | — | — | — | — | — | — | — | — | — |
| BM-08 | updateOwnStock | 2R | 3 | — | — | — | — | — | — | — | — | — | — | — |

Per-operation p99 values for low-frequency paths are diagnostic. In particular, the R1 cancellation path has 225 samples, so its p99 rests on roughly the slowest three responses and does not establish a stable tail capacity estimate. The same limitation applies to other rows with only a few hundred samples; their sample counts and p95 values remain reported separately.

## Resource and persistence

| Run | Stage | App CPU % | App memory % | DB CPU % | DB memory % | Pool active max | Pool pending max | Pool acquire p95 ms | Lock wait p95 ms | Commit p95 ms | Stock delta units | Audit mismatch |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | R | 9.99 | — | 83.69 | 17.21 | 8 | 0 | — | — | — | 510 | 0 |
| 1 | 2R | 15.423 | — | 159.22 | 17.19 | 10 | 15 | — | — | — | 1018 | 0 |
| 1 | recovery | 0.61 | — | 12.49 | 16.96 | 0 | 0 | — | — | — | — | — |
| 2 | R | 9.625 | — | 90.69 | 16.89 | 5 | 0 | — | — | — | 510 | 0 |
| 2 | 2R | — | — | — | — | — | — | — | — | — | — | — |
| 2 | recovery | — | — | — | — | — | — | — | — | — | — | — |
| 3 | R | — | — | — | — | — | — | — | — | — | — | — |
| 3 | 2R | — | — | — | — | — | — | — | — | — | — | — |
| 3 | recovery | — | — | — | — | — | — | — | — | — | — | — |

The earlier auth-mixed diagnostic `b2-run-2-20261129T154953Z-R` had 15-second sampled pool active max 6/pending max 0, while five-second PostgreSQL activity saw ten idle-in-transaction connections at 16:01:30 UTC and Hikari acquisition cumulative time rose 122.45 s in the adjacent interval. That sampled zero missed the short pool event. Corrected repeat1 2R had sampled pool active10/pending15; pool acquisition p95, lock-wait p95, and commit p95 remain unmeasured.

The sampled macOS process RSS became smaller than Actuator JVM heap used during recovery. `lsof` confirms the sampled PID owned both backend listener ports and `jcmd` confirms the 256-MiB initial/1-GiB maximum heap, but the RSS series cannot be interpreted as total application memory. App memory percentage and memory recovery remain unmeasured; subsequent preflight explicitly verifies the listener PID and heap flags.

## SQL plans

| Query | Dataset | Run | Rows estimated | Rows actual | Rows returned | Shared hit blocks | Shared read blocks | Temp blocks | Sort spill KiB | Execution ms | Pool acquire ms | Commit ms | Blocked sessions | Plan hash |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| product_search | small | 1 | — | — | — | — | — | — | — | — | — | — | — | — |
| product_search | small | 2 | — | — | — | — | — | — | — | — | — | — | — | — |
| product_search | small | 3 | — | — | — | — | — | — | — | — | — | — | — | — |
| product_search | scaled | 1 | — | — | — | — | — | — | — | — | — | — | — | — |
| product_search | scaled | 2 | — | — | — | — | — | — | — | — | — | — | — | — |
| product_search | scaled | 3 | — | — | — | — | — | — | — | — | — | — | — | — |
| own_order_cursor | small | 1 | — | — | — | — | — | — | — | — | — | — | — | — |
| own_order_cursor | small | 2 | — | — | — | — | — | — | — | — | — | — | — | — |
| own_order_cursor | small | 3 | — | — | — | — | — | — | — | — | — | — | — | — |
| own_order_cursor | scaled | 1 | — | — | — | — | — | — | — | — | — | — | — | — |
| own_order_cursor | scaled | 2 | — | — | — | — | — | — | — | — | — | — | — | — |
| own_order_cursor | scaled | 3 | — | — | — | — | — | — | — | — | — | — | — | — |
| seller_portion_list | small | 1 | — | — | — | — | — | — | — | — | — | — | — | — |
| seller_portion_list | small | 2 | — | — | — | — | — | — | — | — | — | — | — | — |
| seller_portion_list | small | 3 | — | — | — | — | — | — | — | — | — | — | — | — |
| seller_portion_list | scaled | 1 | — | — | — | — | — | — | — | — | — | — | — | — |
| seller_portion_list | scaled | 2 | — | — | — | — | — | — | — | — | — | — | — | — |
| seller_portion_list | scaled | 3 | — | — | — | — | — | — | — | — | — | — | — | — |

## Contention

| Run | Fixture | Competing carts | Initial stock units | Successful orders | Expected conflicts | Negative stock rows | Partial order rows | Duplicate key rows | Audit mismatch | Lock wait p95 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | last_unit | — | 1 | — | — | — | — | — | — | — |
| 2 | last_unit | — | 1 | — | — | — | — | — | — | — |
| 3 | last_unit | — | 1 | — | — | — | — | — | — | — |
| 1 | adequate_stock | — | — | — | — | — | — | — | — | — |
| 2 | adequate_stock | — | — | — | — | — | — | — | — | — |
| 3 | adequate_stock | — | — | — | — | — | — | — | — | — |

## Per-variant measurements

### Variant evidence — b2-run-1-20261129T152544Z-R

The operation table's `listProducts` row is the unfiltered request. These rows preserve separate search and cursor variants; same-key replay is separate from newly created checkout. Offered/completed columns above are operation occurrences per second, while the journey mix is in iterations. Combined HTTP percentile columns pool actual request samples; they are not averages of route percentiles.

| Operation variant | Samples | p50 ms | p95 ms | p99 ms | Max ms |
| --- | --- | --- | --- | --- | --- |
| filterProducts | 3144 | 31.052 | 54.219 | 122.185 | 564.136 |
| searchProducts | 3144 | 30.661 | 57.856 | 128.318 | 594.984 |
| searchProductsRare | 3144 | 28.462 | 49.74 | 131.422 | 602.941 |
| searchProductsEmpty | 3144 | 16.7 | 31.603 | 68.225 | 582.776 |
| listProductsFirst20 | 3144 | 25.676 | 52.185 | 103.778 | 542.915 |
| listProductsNext20 | 3144 | 26.328 | 52.802 | 119.637 | 580.84 |
| listProductsFirst100 | 3144 | 36.992 | 66.409 | 108.374 | 588.802 |
| listProductsNext100 | 3144 | 39.811 | 69.481 | 122.177 | 608.421 |
| replayCodOrder | 449 | 20.502 | 44.059 | 67.538 | 218.781 |

### Variant evidence — b2-run-2-20261129T154953Z-R

The operation table's `listProducts` row is the unfiltered request. These rows preserve separate search and cursor variants; same-key replay is separate from newly created checkout. Offered/completed columns above are operation occurrences per second, while the journey mix is in iterations. Combined HTTP percentile columns pool actual request samples; they are not averages of route percentiles.

| Operation variant | Samples | p50 ms | p95 ms | p99 ms | Max ms |
| --- | --- | --- | --- | --- | --- |
| filterProducts | 3142 | 37.429 | 84.974 | 256.821 | 1046.695 |
| searchProducts | 3142 | 35.553 | 85.618 | 222.722 | 660.92 |
| searchProductsRare | 3142 | 33.354 | 84.761 | 227.854 | 786.328 |
| searchProductsEmpty | 3142 | 20.631 | 54.249 | 169.607 | 1076.612 |
| listProductsFirst20 | 3142 | 34.444 | 87.787 | 231.302 | 504.809 |
| listProductsNext20 | 3142 | 35.31 | 84.119 | 207.852 | 649.48 |
| listProductsFirst100 | 3142 | 44.901 | 104.402 | 238.36 | 532.264 |
| listProductsNext100 | 3142 | 46.311 | 107.426 | 221.608 | 556.347 |
| replayCodOrder | 448 | 32.091 | 67.185 | 155.589 | 258.582 |

### Variant evidence — b2-run-corrected-1-20261129T165016Z-R

The operation table's `listProducts` row is the unfiltered request. These rows preserve separate search and cursor variants; same-key replay is separate from newly created checkout. Offered/completed columns above are operation occurrences per second, while the journey mix is in iterations. Combined HTTP percentile columns pool actual request samples; they are not averages of route percentiles.

| Operation variant | Samples | p50 ms | p95 ms | p99 ms | Max ms |
| --- | --- | --- | --- | --- | --- |
| filterProducts | 3150 | 34.212 | 63.352 | 98.445 | 688.562 |
| searchProducts | 3150 | 34.132 | 61.022 | 115.238 | 465.171 |
| searchProductsRare | 3150 | 29.005 | 55.177 | 106.866 | 496.941 |
| searchProductsEmpty | 3150 | 17.602 | 36.118 | 64.12 | 347.02 |
| listProductsFirst20 | 3150 | 28.755 | 61.165 | 102.649 | 703.502 |
| listProductsNext20 | 3150 | 30.099 | 58.666 | 95.412 | 690.55 |
| listProductsFirst100 | 3150 | 40.416 | 71.727 | 120.215 | 483.918 |
| listProductsNext100 | 3150 | 42.026 | 75.244 | 119.912 | 551.8 |
| replayCodOrder | 450 | 26.439 | 49.885 | 73.326 | 156.429 |

### Variant evidence — b2-run-corrected-1-20261129T170954Z-2R

The operation table's `listProducts` row is the unfiltered request. These rows preserve separate search and cursor variants; same-key replay is separate from newly created checkout. Offered/completed columns above are operation occurrences per second, while the journey mix is in iterations. Combined HTTP percentile columns pool actual request samples; they are not averages of route percentiles.

| Operation variant | Samples | p50 ms | p95 ms | p99 ms | Max ms |
| --- | --- | --- | --- | --- | --- |
| filterProducts | 6300 | 45.536 | 102.547 | 210.273 | 745.658 |
| searchProducts | 6300 | 47.543 | 104.242 | 214.952 | 613.218 |
| searchProductsRare | 6300 | 44.823 | 104.766 | 193.02 | 560.283 |
| searchProductsEmpty | 6300 | 28.379 | 68.533 | 152.41 | 382.075 |
| listProductsFirst20 | 6300 | 48.494 | 108.191 | 197.831 | 685.866 |
| listProductsNext20 | 6300 | 48.459 | 104.755 | 205.482 | 668.871 |
| listProductsFirst100 | 6300 | 58.557 | 121.78 | 218.578 | 766.892 |
| listProductsNext100 | 6300 | 58.136 | 122.648 | 219.152 | 850.133 |
| replayCodOrder | 899 | 35.127 | 82.273 | 189.561 | 571.402 |

### Variant evidence — b2-run-corrected-2-20261129T173935Z-R

The operation table's `listProducts` row is the unfiltered request. These rows preserve separate search and cursor variants; same-key replay is separate from newly created checkout. Offered/completed columns above are operation occurrences per second, while the journey mix is in iterations. Combined HTTP percentile columns pool actual request samples; they are not averages of route percentiles.

| Operation variant | Samples | p50 ms | p95 ms | p99 ms | Max ms |
| --- | --- | --- | --- | --- | --- |
| filterProducts | 3151 | 35.277 | 66.719 | 100.941 | 263.633 |
| searchProducts | 3151 | 36.022 | 63.602 | 103.555 | 340.05 |
| searchProductsRare | 3151 | 31.624 | 63.131 | 95.144 | 553.777 |
| searchProductsEmpty | 3151 | 19.386 | 41.204 | 71.207 | 235.347 |
| listProductsFirst20 | 3151 | 32.647 | 65.528 | 99.32 | 243.079 |
| listProductsNext20 | 3151 | 33.578 | 62.848 | 98.127 | 547.684 |
| listProductsFirst100 | 3151 | 43.153 | 77.913 | 116.345 | 259.627 |
| listProductsNext100 | 3151 | 44.722 | 81.094 | 113.656 | 558.917 |
| replayCodOrder | 450 | 24.069 | 43.231 | 82.14 | 307.875 |
