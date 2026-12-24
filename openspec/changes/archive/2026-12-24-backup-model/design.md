## Decisions

- **Both models race; the first one is not given up.** The backup may be overloaded too, or its quota spent, and then the call goes on as before.
- **`gemini-3.1-flash-lite`.** Free of charge, calls tools, and takes the thinking level "minimal". Google shuts it down on May 7, 2027. Alternative: `gemini-3.6-flash`, also free; a larger model may have a smaller free quota, and Google publishes no numbers.
- **Each request starts with the main model.** Alternative: stay on the backup after it won once. Rejected for now: it needs a rule for the way back, and it is not known how long an overload lasts.
- **A spent quota (429) brings no copy.** It is not a slow model, and the user is told about it.
- **The conversation goes to either model unchanged.** Google asks to send the parts of another model back as they came and says that its backend manages compatibility.

## Risks

- A call that changes between the models was not tried on the real API. If Gemini refused the other model's thought signatures, the request after a switch would fail. A call by voice has to show it.
- Under an overload most requests go out twice or more and use up the free quota sooner.
