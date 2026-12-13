# Build a Web App: House Construction Expense & Fund Tracker

Build a responsive web application called **House Construction Expense & Fund Tracker**.

The application tracks house construction expenses, cash and bank balances, and the owner's private loan and fixed-deposit figures.

It is designed for one owner (the account holder) and one or more helpers with restricted access. All amounts must be displayed in Indian Rupees (₹). Dates must be displayed in DD-MM-YYYY format.

## 1. Sign-in and users

- No public sign-up.
- Users sign in using their email address and a one-time verification code sent to their email.
- Only accounts added by the owner can sign in.
- There are two access levels:

**Owner**

- The owner's fixed email address is `nikhilrp15@gmail.com`.
- The owner has full access to all application features.

**Helper**

- Every other authorized user is treated as a helper.
- The owner can add helpers using their name and email address.
- Helpers can access only the Dashboard and its operations.
- Helpers cannot access Import & Backup or Private Overview.

### Access control

- The navigation menu contains Dashboard, Import & Backup and Private Overview.
- Import & Backup and Private Overview must not appear in the helper's menu.
- If a helper manually enters the URL of either restricted page, show a Page Not Found screen.
- Enforce all permissions on the server/API level as well. Hiding navigation items alone is insufficient.
- Never return private financial information through APIs to unauthorized users.

**Private Overview access restriction (IMPORTANT CHANGE):**

- Remove the existing Private Overview password functionality completely.
- Do not ask for any password when opening Private Overview.
- Only the authenticated account with the exact email `nikhilrp15@gmail.com` can access Private Overview.
- Verify the authenticated user's email on the server for every private API request.
- Do not rely on frontend checks, hidden routes or local storage for authorization.
- All other accounts, including helpers, must receive an unauthorized/not-found response when attempting to access the private page or its APIs.
- Do not expose private figures in page source, browser state, API responses, or network requests for unauthorized users.
- The owner should be able to open and close the Private Overview normally without entering a password.

---

## 2. Dashboard – Construction Dashboard

The Dashboard is the home page for both owner and helper.

### Four summary cards

Display:

1. Total Balance in Hand

   - Show an Edit Balance button.

2. Total Balance in Account

   - Show an Edit Balance button.

3. Actual Total Balance

   - Automatically calculate Hand + Account.

4. Total Construction Expenses

   - Display in red.
   - Calculate the sum of all expenses, not just the currently displayed page or filtered results.

### Edit balance

When clicking Edit Balance:

- Open a dialog.
- Enter the new balance amount.
- Select adjustment date (today by default).
- Enter an optional note.
- Save the adjustment.
- Add a record to balance history.

Balance adjustments must not create expenses.

### Balance history

Display every balance change.

Columns:

- Date
- Type
- Account (Hand or Account)
- Amount
- Balance After
- Note

Supported types:

- Manual
- Expense added
- Expense edited
- Expense deleted
- Import snapshot
- Payment type assigned

### Bank to Hand / Hand to Bank transfer

Provide a transfer button.

When clicked, open a dialog with:

- Bank to Hand
- Hand to Bank
- Amount
- Optional note

Rules:

- Never allow transferring more than the available balance.
- Bank to Hand decreases Account and increases Hand.
- Hand to Bank decreases Hand and increases Account.
- No expense should be created.
- Add two balance-history records, one for each affected balance.
- A return transfer should have a meaningful history title such as "Return from hand to bank".
- Update the Private Overview's Bank and Hand figures as well, if those figures have already been configured.
- Do not change FD figures.

### Expense list

Display a paginated expense table.

Columns:

- Number
- Date
- Name
- Amount
- Payment Type
- Description
- Actions

Payment types:

- Hand
- Account
- Not set

### Sorting

- Date and amount must be sortable.
- Default sort: newest date first.
- Expenses on the same date must retain their original insertion order.
- When date sorting is reversed, the original insertion order within the same date must also reverse.

### Search and filters

- Search by expense name.
- Filter by From Date.
- Filter by To Date.
- Filter by Payment Type.
- Provide Clear Filters when filters are active.

### Pagination

- Support pagination.
- Numbering must continue across pages (1, 2, 3...) and must not restart on each page.

### Empty states

When there are no expenses:

"No expenses yet"

Show a prompt to add the first expense.

When filters return no results:

"No expenses match these filters"

### Expense details drawer

Clicking an expense 3 dot button should show 3 available actions.

Available actions:

- Edit
- Copy expense link
- Delete

### Add expense

Provide an Add Expense button. (this button should be in top most of the dashboard screen)

Dialog fields:

- Name (required)
- Amount (required, positive number)
- Date (required)
- Payment Type (required dropdown: Hand or Account)
- Description (optional)

### Expense effects on balances ((in both dashboard and private overview))

**Adding an expense**

- Subtract the amount from the selected payment balance. 
- Add a balance-history record.

**Editing an expense**

- Adjust the relevant balance by the difference.
- Correctly handle payment-type changes.
- Add a balance-history record.

**Deleting an expense**

- Ask for confirmation.
- Confirmation message:

"Its amount goes back to the account it was paid from. This cannot be undone."

- Return the amount to its original payment balance.
- Add a balance-history record.

Refresh all dashboard cards immediately after each operation.

### Downloads

Provide a Expense Download Button in the top in PDF format

Requirements:

- All exports must contain numbered expense rows.
- Excel must contain actual date and numeric amount values.
- PDF must contain a properly formatted expense table.
- Export all records when All Expenses is selected.
- Respect active filters when Filtered Expenses is selected.
Update the downloaded PDF to display these four dashboard values at the top:

Total Construction Expense
Total Balance in Hand
Total Balance in Account
Actual Total Balance
Fetch all four values from the Dashboard, not the Private Overview. Below these summary figures, display the detailed list of expenses.

### Owner-only actions

The owner additionally sees:

- Import Data button linking to Import & Backup.
- Private Overview navigation.
- All owner management functionality.

Helpers must not see these options.

### Notifications and loading

- Display success and failure toast notifications.
- Use loading skeletons.
- Provide useful error messages.

---

## 3. Import & Backup – Owner Only

This section is accessible only to `nikhilrp15@gmail.com`.

### A. Import expenses from JSON

Provide two ways to import:

1. Upload a JSON file.
2. Paste JSON text directly.

The import functionality must support the JSON format generated from the owner's existing construction expense report.

**Required JSON structure**

The application must support this structure:

```json
{
  "format": "house-construction-expense-import",
  "version": 1,
  "source": {
    "file": "construction-dashboard-2026-12-06.pdf",
    "reportGeneratedAtUtc": "2026-12-06 18:33",
    "currency": "INR",
    "dateFormat": "YYYY-MM-DD"
  },
  "importInstructions": {
    "recommendedMode": "add_missing_only",
    "doNotUpdateBalances": true,
    "paymentTypeValues": ["Hand", "Account", ""],
    "emptyPaymentTypeMeaning": "Not set",
    "reviewRequiredSourceRows": [31, 39]
  },
  "reportSnapshot": {
    "totalExpenses": 392295.30,
    "balanceInHand": 24240.00,
    "balanceInAccount": 575594.70,
    "actualTotalBalance": 599834.70
  },
  "expenses": [
    {
      "sourceRowNumber": 1,
      "date": "2026-12-04",
      "name": "yakob , send to chachan",
      "amount": 14300,
      "paymentType": "Account",
      "description": ""
    }
  ]
}
```

The example above demonstrates the structure. The importer must support all 53 expense records in the supplied JSON file, not just the example record.

**Expense field mapping**

| JSON field      | Application field  |
| --------------- | ------------------ |
| sourceRowNumber | Source row number  |
| date            | Expense date       |
| name            | Expense name       |
| amount          | Expense amount     |
| paymentType     | Payment type       |
| description     | Description        |
| needsReview     | Review indicator   |
| reviewNote      | Review explanation |

Mapping rules:

- `Hand` must be imported as Hand.
- `Account` must be imported as Account.
- Empty `paymentType` must be imported as Not set.
- Preserve expense names exactly as provided.
- Preserve decimal amounts.
- Preserve descriptions.
- Preserve the original date.
- Support optional review information.
- Ignore source-only metadata when creating expense records, but retain relevant information for import history.

### B. JSON validation and preview

Before importing, validate all records and show a preview.

Validation rules:

- Name must not be empty.
- Amount must be a positive number.
- Date must be a valid date.
- Payment type must be Hand, Account or empty.
- Invalid records must be highlighted.
- Rows with missing dates must be marked Needs Review.
- Rows with `needsReview: true` must also be highlighted.
- Show the review explanation from `reviewNote`.
- Do not silently change uncertain dates.
- Allow the owner to review and correct records before importing.

Display:

- Total records found.
- Valid records.
- Invalid records.
- Records requiring review.
- Duplicate records.
- Total expense amount.

### C. Duplicate detection

The application must avoid importing expenses that already exist.

- Detect duplicates using a reliable matching strategy based on date, name, amount, payment type and description.
- Do not use sourceRowNumber alone as the unique identifier.
- Show duplicate records in the preview.
- Skip existing expenses in Add Missing Only mode.
- Do not accidentally duplicate expenses during repeated imports.

### D. Import modes

Provide two import options:

**1. Add Missing Only (Recommended)**

- Import only expenses that do not already exist.
- Skip duplicates.
- Preserve existing expenses.
- Do not modify existing dashboard balances.
- Do not overwrite existing records.

**2. Replace Everything**

- Ask for confirmation before proceeding.
- Clearly explain that existing expenses will be replaced.
- Replace the expense list with the valid imported records.
- Preserve the existing balance values.
- Do not automatically deduct expenses from Hand or Account.

### E. Critical import balance rule

**IMPORTING EXPENSES MUST NEVER MODIFY DASHBOARD BALANCES.**

This is extremely important.

The imported JSON contains historical expenses that have already been accounted for in the current financial figures.

Therefore:

- Do not subtract imported expenses from Hand.
- Do not subtract imported expenses from Account.
- Do not create Expense Added balance-history entries for imported historical expenses.
- Do not recalculate balances from imported expenses.
- Do not treat the report's balance figures as new expense transactions.

The `reportSnapshot` values are informational reference values only.

If the owner wants to update dashboard balances to match the PDF, the owner can manually use Edit Balance separately.

For reference, the December 6 report contains:

- Total Expenses: ₹3,92,295.30
- Balance in Hand: ₹24,240.00
- Balance in Account: ₹5,75,594.70
- Actual Total Balance: ₹5,99,834.70

Do not automatically overwrite existing balances using these figures.

### F. Import history

Every import must be recorded.

Show:

- Import date and time.
- Source file name.
- Import mode.
- Total records detected.
- Imported records.
- Skipped duplicates.
- Invalid records.
- Records requiring review.
- Total imported expense amount.

### G. Backup and restore

**Download Full Backup**

Provide a downloadable JSON backup containing:

- All expenses.
- Balance history.
- Fixed deposits.
- Loan withdrawals.
- Private adjustments.
- Import history.
- Application settings.

Never include any password or authentication secrets.

**Restore Backup**

- Upload a previously generated backup.
- Validate the backup structure.
- Show a preview.
- Ask for confirmation.
- Replace current data only after confirmation.
- Preserve data consistency.

Display a warning:

"This backup contains private financial data. Store it securely and do not share it with unauthorized people."

### H. Financial summary

Provide a summary panel with key financial figures and a downloadable/printable PDF.

---

## 4. Private Overview – Owner Only

**IMPORTANT: This page must not have a password.**

Only the authenticated account `nikhilrp15@gmail.com` can access this page.

- No password dialog.
- No password field.
- No password verification.
- No 12-hour unlock mechanism.
- No password-based lock/unlock feature.
- The owner's email authorization must be checked on the server for every private API request.
- Helpers and other users must never receive private figures.

### Private Overview cards

Display these eight financial cards:

1. Total Loan Credited
2. Total FD
3. My Amount in FD
4. Loan Amount in FD
5. Total Expenses
6. Amount in Hand
7. Amount in Bank
8. Total Bank Balance + Hand Balance

### Card calculations

**Total FD**

My Amount in FD + Loan Amount in FD.

**Loan Amount in FD**

Decreases with each loan withdrawal.

**Total Expenses**

Must use the same expense total as the Dashboard.

**Total Bank Balance + Hand Balance**

Bank balance + Hand balance.

FD must never be included in this figure.

**Amount in Bank**

Bank balance only, excluding fixed deposits.

### Card editing

- Cards without configured values show Enter Value.
- Configured cards show Edit.
- Each edit requires a value and date.
- An optional note can be entered.
- Preserve previous values in the change history.
- Private adjustments must never change dashboard balances.

### Loan withdrawals from FD

Provide a withdrawal list.

Columns:

- Number
- Date
- Amount
- Note
- Actions

Features:

- Add withdrawal.
- Edit withdrawal.
- Delete withdrawal.
- Automatically number withdrawals.

Rules:

Adding a withdrawal:

- Deduct the withdrawal amount from Loan Amount in FD.
- Add a private history entry.

Editing a withdrawal:

- Correctly reverse the old withdrawal and apply the new amount.
- Update the loan FD balance.

Deleting a withdrawal:

- Return the amount to Loan Amount in FD.
- Ask for confirmation.

### Private change history

Show every private financial adjustment.

Columns:

- Date
- Field
- Previous Value
- New Value
- Note

### Import values

Provide an Import Values option to import private financial figures from a file.

Validate the imported data and show a preview before applying changes.

Private figures must remain separate from dashboard balances.

### Private summary PDF

Provide a downloadable PDF containing:

- All private financial cards.
- Loan withdrawals.
- Current FD values.
- Private change history.
- Total construction expenses.

---

## 5. Look and Feel

Use a clean, professional financial dashboard design.

### Design

- Sidebar navigation on desktop.
- Drawer navigation on mobile.
- Modern summary cards.
- Clear typography.
- Consistent spacing.
- Responsive tables.
- Professional dialogs and side drawers.

### Colors

- Positive balances: Green.
- Expenses: Red.
- Neutral information: Grey/Blue.
- Light mode and Dark mode.

### User experience

- Every delete action requires confirmation.
- All forms should have validation.
- Provide useful empty states.
- Provide loading skeletons.
- Show success and failure notifications.
- Use appropriate currency formatting.
- Support mobile and desktop screens.

---

## 6. Important Development Requirements

- Use a proper database for persistent storage.
- Never rely only on frontend access restrictions.
- Validate all inputs on the backend.
- Enforce owner/helper permissions on every protected API.
- Store monetary values using an accurate decimal type, not floating-point calculations.
- Ensure expense and balance operations are transaction-safe.
- Maintain accurate balance history.
- Do not allow unauthorized users to access private financial data.
- Ensure JSON import does not create unintended balance changes.
- Implement duplicate detection.
- Make backup and restore reliable.
- Use proper error handling.
- Keep the application maintainable and modular.

##7. add an install button
Add an install button so my users can add this app to their home screen. The mobile app is already switched on in Settings.

**Final priority:**

Build the complete application with all the features above. Preserve the existing business rules and financial calculations.

The only two requested functional modifications are:

1. Replace password-based Private Overview access with strict owner-email-based access (`nikhilrp15@gmail.com`).
2. Support the supplied PDF-based JSON expense import, including all 53 records, validation, duplicate detection, review flags and the rule that historical imports must not affect dashboard balances.

Do not remove or simplify any other existing functionality.
