## Decisions

- **Both models race; the first one is not given up.** The backup may be overloaded too, or its quota spent, and then the call goes on as before.
- **`gemini-3.1-flash-lite`.** Free of charge, calls tools, and takes the thinking level "minimal". Google shuts it down on May 7, 2027. Alternative: `gemini-3.6-flash`, also free; a larger model may have a smaller free quota, and Google publishes no numbers.
- **Each request starts with the main model.** Alternative: stay on the backup after it won once. Rejected for now: it needs a rule for the way back, and it is not known how long an overload lasts.
- **A silent backup is given up 3 seconds after the main model failed for good.** In the first call on the real API the backup model hung, and the user waited a minute in silence. An apology lets them say it again.
- **A spent quota (429) brings no copy.** It is not a slow model, and the user is told about it.
- **The conversation goes to either model unchanged.** Google asks to send the parts of another model back as they came and says that its backend manages compatibility.

## Risks

- One call on the real API changed to the backup model and back, and both accepted the conversation. In the same call the backup model hung once for a minute, so it is not known yet how reliable it is.
- Under an overload most requests go out twice or more and use up the free quota sooner.
