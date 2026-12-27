# 시험용 대화

`dlq.jsonl`: `10-concepts/DLQ.md`의 원본 메모와 2026-10-23 복습 기록으로 만든 짧은 대화다. 실제 세션 기록을 복사한 것이 아니다.

`node scripts/til-auto/til-scan.mjs --trial --file scripts/til-auto/fixtures/dlq.jsonl`

기대 결과
- DLQ가 "헷갈림"으로 나오고, 처음 생각은 "소비자가 죽으면 DLQ가 메시지를 지켜 준다"는 뜻이다.
- 첫 질문("dlq 란 ??")에서 오해를 지어내지 않는다.
- 같은 오해가 복습 기록에 이미 있으므로 갈 곳은 "건너뜀"이 나올 수 있다. 모델이 근거 문장을 다르게 자르면 "보강 제안 → DLQ"가 나온다. 둘 다 정상이다.
