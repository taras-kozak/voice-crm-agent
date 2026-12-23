## Decisions

- **Two seconds.** The slowest of the normal replies took 2.2 seconds in all, and nothing lay between that and 7.2. Waiting longer only adds silence; less would send many requests twice.
- **Only a silent request.** One whose reply has begun, or which the API refused and which is being tried again, gets no copy: the first is on its way, and an overloaded API needs no more load. For the same reason a copy that fails is not tried again.
- **Only at the thinking level "minimal".** The two seconds were measured there. Above it the API says nothing while the model thinks, so ordinary requests would go out twice.
- **The first complete reply that can be used wins**, and only it is acted on, so no tool runs twice. A reply cut at the token limit, blocked or empty does not beat a request that is still open.
- **The save is announced in code.** The server knows the outcome before the model does. The model still replies after it, since the user may have asked for more in the same breath. The request goes out while the sentence is still spoken, so its result can only say that the user was told. When they cut it off, a note in the next request corrects that.

## Risks

- When the first request fails or ends without a usable reply and its copy hangs, the user waits for the copy until the limit of 60 seconds, as they do when a single request hangs.
- Whether the copy is faster was not measured: that needs calls on a real key. When Google holds back the key itself, both requests hang. The log's `copy` field will show it.
- About one request in ten goes out twice, which uses up a free tier sooner. On the server's key the request that was given up counts as much as the reply.
