# Halyard Freight quote desk

## Rule for changing the email reader (public/parser.js)

When a reading rule must tell a real value from a look-alike, write it to reject the known bad shape (for example "a street name follows this 5-digit number"), never to allow only the words seen in the sample emails. Before calling it done, add a test with the same details in the opposite order (delivery before pickup, "to X from Y"). If a test with a known right answer fails, fix the reader, not the test.

Why: a ZIP rule that allowed only a hand-picked list of following words passed every first-draft test, then missed the delivery ZIP in "Need a reefer to 75201 from 43215", because "from" wasn't on the list. The sample emails all put pickup first, so the gap stayed hidden until an email in the other order arrived.
