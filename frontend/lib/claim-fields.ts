/** The values every claim needs, as in app/services/quality.py. */
export const requiredFields = {
  identity: ["patient_name", "policy_number"],
  discharge_summary: ["admission_date", "discharge_date", "final_diagnosis", "hospital_name"],
  itemized_bill: ["line_items", "total_amount", "currency"],
} as const;

export type ClaimSection = keyof typeof requiredFields;
export const claimSections = Object.keys(requiredFields) as ClaimSection[];
