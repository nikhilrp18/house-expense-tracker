export const OWNER_EMAIL = 'nikhilrp15@gmail.com'

export const PAYMENT_TYPES = ['Hand', 'Account', 'Not set']

export const PRIVATE_FIELDS = [
  { key: 'total_loan_credited', label: 'Total Loan Credited', editable: true },
  { key: 'total_fd', label: 'Total FD', editable: false, computed: true },
  { key: 'my_amount_in_fd', label: 'My Amount in FD', editable: true },
  { key: 'loan_amount_in_fd', label: 'Loan Amount in FD', editable: true },
  { key: 'total_expenses', label: 'Total Expenses', editable: false, computed: true },
  { key: 'amount_in_hand', label: 'Amount in Hand', editable: true },
  { key: 'amount_in_bank', label: 'Amount in Bank', editable: true },
  { key: 'bank_plus_hand', label: 'Total Bank Balance + Hand Balance', editable: false, computed: true },
]

export const PRIVATE_FIELD_LABELS = Object.fromEntries(
  PRIVATE_FIELDS.map((f) => [f.key, f.label]),
)

export const EDITABLE_PRIVATE_KEYS = PRIVATE_FIELDS
  .filter((f) => f.editable)
  .map((f) => f.key)

export const PAGE_SIZE = 15
