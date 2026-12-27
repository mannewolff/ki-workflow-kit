<!-- SPDX-License-Identifier: MIT -->
# Chapter app-comments — free comments from the app
<!-- de: a09e09b91076 -->

Whatever is not marked as Pro belongs to Community.

## Free comment on a card
<!-- de: d93886b7dd74 -->

<!-- rule: R-app-free-comment -->

**Pro.** **A free comment from the app is an ordinary comment of the human on the card and triggers nothing by itself.** **Text and access:** It carries exactly the text the human entered, with nothing added and nothing changed, and reaches the board through the app's own access, not through the kit. **Effect:** It takes effect only where the kit is explicitly waiting for a comment of the human on exactly this card, for example for a yes or no. Whether the human may decide there is checked by the kit as for every comment on the board. **No effect otherwise:** Anywhere else it answers no question, decides no halt, chooses no path, approves nothing and moves no card, whatever it says. Nor is it a message in the conversation: the AI does not reply to it, and no question arises from it. Answers, decisions, approvals and the conversation keep their own ways in the app. **Not accepted:** A text that begins with a heading of the kit (for example `## Antwort` or `## Freigegebene Fassung`, in English `## Answer` or `## Approved version`) or with `Ueberholt durch Plan #` (in English `Superseded by plan #`), or that contains a `kit-…` block, is not accepted on this way, because the kit could read it as an answer, an approval or an order. The app gives the reason in everyday language, and the entered text stays in place; it is never changed silently. **Remaining effect:** Lines such as `Ursache:` and `Reparatur:` are accepted, because these words also occur in ordinary sentences. At most they can keep the clean-up from closing a task, as with any comment on the board; they approve nothing and move nothing.
