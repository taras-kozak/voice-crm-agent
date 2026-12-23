## Decisions

- **Two seconds.** The slowest of the normal replies took 2.2 seconds in all, and nothing lay between that and 7.2. Waiting longer only adds silence; less would send many requests twice.
- **Only a silent request.** One whose reply has begun, or which the API refused and which is being tried again, gets no copy: the first is on its way, and an overloaded API needs no more load.
- **The first complete reply wins**, and only it is acted on, so no tool runs twice.
- **The save is announced in code.** The server knows the outcome before the model does. The model still replies after it, since the user may have asked for more in the same breath.

## Risks

- Whether the copy is faster was not measured: that needs calls on a real key. When Google holds back the key itself, both requests hang. The log's `copy` field will show it.
- About one request in ten goes out twice, which uses up a free tier sooner. On the server's key such a reply counts twice against the budget.
