import fixture from "@/public/demo/sample-claim.json";
import type { ClaimJob, ClaimResponse, ClaimReview, FieldEvidence } from "./api";
import { fieldLabel, getRecord } from "./claim-format";
import { findProblems } from "./sample-checks";

/** Fictional claims for the demo workspace. A failed claim has no result. */
export type SampleClaim = {
  job: ClaimJob;
  result: ClaimResponse | null;
  review?: ClaimReview;
  /** What the page shows where the extracted value is missing or was misread. */
  printed?: { policyNumber?: string; admissionDate?: string; diagnosis?: string; missedCharge?: { date: string; description: string; amount: number } };
  /** Images of the pages, for the one claim that has a real PDF. */
  images?: Array<{ title: string; src: string }>;
};

const createdAt = "2026-07-12T03:45:00.000Z";

const curated: SampleClaim[] = [
  {
    job: {
      job_id: "demo-claim-rohini-deshmukh",
      tenant_id: "sample",
      claim_id: "CLM-DEMO-1001",
      filename: "rohini-deshmukh-cashless-claim.pdf",
      status: "succeeded",
      created_at: createdAt,
      updated_at: "2026-07-12T03:50:31.000Z",
      page_count: 8,
      file_size_bytes: 1843200
    },
    result: {
      claim_id: "CLM-DEMO-1001",
      status: "success",
      page_classification: [
        { page_number: 0, document_type: "claim_forms", confidence: "high", description: "Claim form with patient and policy identifiers" },
        { page_number: 1, document_type: "identity_document", confidence: "high", description: "Government identity proof" },
        { page_number: 2, document_type: "discharge_summary", confidence: "high", description: "Hospital discharge summary" },
        { page_number: 3, document_type: "prescription", confidence: "medium", description: "Medication instructions attached to discharge notes" },
        { page_number: 4, document_type: "itemized_bill", confidence: "high", description: "Room, procedure, and medicine charges" },
        { page_number: 5, document_type: "itemized_bill", confidence: "high", description: "Continuation of itemized hospital bill" },
        { page_number: 6, document_type: "cash_receipt", confidence: "high", description: "Payment receipt for the patient's share" },
        { page_number: 7, document_type: "investigation_report", confidence: "high", description: "Blood test and ultrasound reports" }
      ],
      extracted_data: {
        identity: {
          patient_name: "Rohini Deshmukh",
          date_of_birth: "1984-02-14",
          gender: "Female",
          blood_group: "B+",
          address: "42 Lakeview Road, Pune, Maharashtra",
          contact_number: "98XXXXXX21",
          email: "rohini.deshmukh@example.com",
          id_number: "XXXX-XXXX-2314",
          policy_number: "NHI-884210-03",
          insurance_provider: "Northstar Health Insurance",
          bank_account_number: null,
          bank_name: null,
          ifsc_routing_number: null,
          swift_code: null,
          extra_fields: {
            nominee_name: "Rohan Deshmukh",
            claim_type: "cashless"
          }
        },
        discharge_summary: {
          admission_date: "2026-06-29",
          discharge_date: "2026-07-02",
          length_of_stay: "3 days",
          admission_diagnosis: "Acute appendicitis",
          final_diagnosis: "Acute appendicitis",
          attending_physician: "Dr. Neha Rao",
          hospital_name: "CityCare Multi Speciality Hospital",
          mrn: "MRN-778421",
          treatment_summary: "Patient underwent laparoscopic appendectomy with uneventful post-operative recovery.",
          discharge_medications: ["Cefixime 200 mg twice daily for 5 days", "Pantoprazole 40 mg once daily for 7 days"],
          follow_up_instructions: "Surgical review after 7 days; keep incision dry.",
          condition_at_discharge: "Stable",
          prescriptions: [
            { drug_name: "Cefixime", dosage: "200 mg", frequency: "BID", duration: "3 days" },
            { drug_name: "Pantoprazole", dosage: "40 mg", frequency: "OD", duration: "7 days" }
          ],
          extra_fields: {
            surgery_date: "2026-06-29"
          }
        },
        itemized_bill: {
          currency: "INR",
          bill_number: "CCH-IP-1189",
          bill_date: "2026-07-02",
          hospital_name: "CityCare Multi Speciality Hospital",
          patient_name: "Rohini Deshmukh",
          line_items: [
            { date: "2026-06-29", description: "Semi-private room and nursing", quantity: 3, unit_price: 4500, amount: 13500 },
            { date: "2026-06-29", description: "Laparoscopic appendectomy, theatre and anaesthesia", quantity: 1, unit_price: 62000, amount: 62000 },
            { date: "2026-07-02", description: "Medicines and consumables", quantity: 1, unit_price: 14420, amount: 14420 },
            { date: "2026-06-29", description: "Blood tests and abdominal ultrasound", quantity: 1, unit_price: 4600, amount: 4600 },
            { date: "2026-06-29", description: "Registration and admission", quantity: 1, unit_price: 950, amount: 950 }
          ],
          subtotal: 95470,
          tax: 0,
          discount: 3500,
          insurance_payment: 91020,
          total_amount: 91970,
          patient_responsibility: 950,
          payment_method: "UPI and insurer settlement",
          extra_fields: {
            receipt_number: "RCPT-CC-4092"
          }
        }
      },
      errors: [],
      processing_summary: {
        total_pages: 8,
        demo: true
      }
    }
  },
  {
    job: {
      job_id: "demo-claim-kabir-shah",
      tenant_id: "sample",
      claim_id: "CLM-DEMO-1002",
      filename: "kabir-shah-reimbursement.pdf",
      status: "partial",
      created_at: createdAt,
      updated_at: "2026-07-12T03:52:18.000Z",
      page_count: 6,
      file_size_bytes: 1310720,
      error: null,
    },
    result: {
      claim_id: "CLM-DEMO-1002",
      status: "partial",
      page_classification: [
        { page_number: 0, document_type: "claim_forms", confidence: "high", description: "Reimbursement claim form" },
        { page_number: 1, document_type: "identity_document", confidence: "high", description: "PAN and address proof copy" },
        { page_number: 2, document_type: "discharge_summary", confidence: "high", description: "Discharge sheet for dengue fever admission" },
        { page_number: 3, document_type: "prescription", confidence: "low", description: "Handwritten prescription, hard to read" },
        { page_number: 4, document_type: "itemized_bill", confidence: "high", description: "Hospital bill summary" },
        { page_number: 5, document_type: "investigation_report", confidence: "medium", description: "Platelet count reports" }
      ],
      extracted_data: {
        identity: {
          patient_name: "Kabir Shah",
          date_of_birth: "1983-09-09",
          gender: "Male",
          blood_group: null,
          address: "18 Garden Street, Ahmedabad, Gujarat",
          contact_number: "98XXXXXX47",
          email: "kabir.shah@example.com",
          id_number: "XXXXX1234X",
          policy_number: "CBA-221904-01",
          insurance_provider: "CareBridge Assurance",
          bank_account_number: "XXXXXX4410",
          bank_name: "Suvarna Cooperative Bank",
          ifsc_routing_number: "SUVA0000912",
          swift_code: null,
          extra_fields: {
            claim_type: "reimbursement"
          }
        },
        discharge_summary: {
          admission_date: "2026-05-18",
          discharge_date: "2026-05-22",
          length_of_stay: "4 days",
          admission_diagnosis: "Dengue fever with thrombocytopenia",
          final_diagnosis: "Dengue fever with thrombocytopenia",
          attending_physician: "Dr. Sameer Kulkarni",
          hospital_name: "Sunrise Medical Centre",
          mrn: "SMC-229814",
          treatment_summary: "IV fluids, monitoring, antipyretics, and platelet trend review.",
          discharge_medications: ["Paracetamol 650 mg as needed"],
          follow_up_instructions: "Repeat CBC after 3 days and return if fever recurs.",
          condition_at_discharge: "Improved",
          prescriptions: [],
          extra_fields: {}
        },
        itemized_bill: {
          currency: "INR",
          bill_number: "SMC-B-90872",
          bill_date: "2026-05-22",
          hospital_name: "Sunrise Medical Centre",
          patient_name: "Kabir Shah",
          line_items: [
            { date: "2026-05-18", description: "General ward charges", quantity: 4, unit_price: 2500, amount: 10000 },
            { date: "2026-05-18", description: "Physician visits", quantity: 5, unit_price: 900, amount: 4500 },
            { date: "2026-05-19", description: "Pathology tests", quantity: 1, unit_price: 7600, amount: 7600 },
            { date: "2026-05-22", description: "Pharmacy", quantity: 1, unit_price: 4350, amount: 4350 }
          ],
          subtotal: 26450,
          tax: 0,
          discount: 0,
          insurance_payment: 0,
          total_amount: 26450,
          patient_responsibility: 26450,
          payment_method: "card",
          extra_fields: {
            investigation_notes: "CBC reports attached"
          }
        }
      },
      errors: ["The handwritten prescription on page 4 could not be read. The other pages were extracted."],
      processing_summary: {
        total_pages: 6,
        demo: true
      }
    }
  },
  {
    job: {
      job_id: "demo-claim-nilam-iyer",
      tenant_id: "sample",
      claim_id: "CLM-DEMO-1003",
      filename: "nilam-iyer-daycare-claim.pdf",
      status: "succeeded",
      created_at: createdAt,
      updated_at: "2026-07-12T03:51:02.000Z",
      page_count: 4,
      file_size_bytes: 786432
    },
    result: {
      claim_id: "CLM-DEMO-1003",
      status: "success",
      page_classification: [
        { page_number: 0, document_type: "claim_forms", confidence: "high", description: "Daycare claim form" },
        { page_number: 1, document_type: "discharge_summary", confidence: "medium", description: "Daycare procedure summary" },
        { page_number: 2, document_type: "itemized_bill", confidence: "high", description: "Procedure and consumables bill" },
        { page_number: 3, document_type: "cash_receipt", confidence: "high", description: "Final payment receipt" }
      ],
      extracted_data: {
        identity: {
          patient_name: "Nilam Iyer",
          date_of_birth: "1961-11-03",
          gender: "Female",
          blood_group: null,
          address: null,
          contact_number: "97XXXXXX80",
          email: null,
          id_number: null,
          policy_number: "NHI-654882-02",
          insurance_provider: "Northstar Health Insurance",
          bank_account_number: null,
          bank_name: null,
          ifsc_routing_number: null,
          swift_code: null,
          extra_fields: {
            claim_type: "daycare"
          }
        },
        discharge_summary: {
          admission_date: "2026-04-11",
          discharge_date: "2026-04-11",
          length_of_stay: "Day care",
          admission_diagnosis: "Senile cataract, right eye",
          final_diagnosis: "Senile cataract, right eye",
          attending_physician: "Dr. Arvind Menon",
          hospital_name: "VisionPlus Eye Hospital",
          mrn: "VPEH-55109",
          treatment_summary: "Phacoemulsification with intraocular lens implant under topical anaesthesia, same-day discharge.",
          discharge_medications: ["Moxifloxacin eye drops four times daily", "Lubricant eye drops six times daily"],
          follow_up_instructions: "Review next morning for removal of the eye patch.",
          condition_at_discharge: "Stable",
          prescriptions: [
            { drug_name: "Moxifloxacin eye drops", dosage: "1 drop", frequency: "QID", duration: "2 weeks" }
          ],
          extra_fields: {}
        },
        itemized_bill: {
          currency: "INR",
          bill_number: "VPEH-DC-44019",
          bill_date: "2026-04-11",
          hospital_name: "VisionPlus Eye Hospital",
          patient_name: "Nilam Iyer",
          line_items: [
            { date: "2026-04-11", description: "Cataract daycare package", quantity: 1, unit_price: 38500, amount: 38500 },
            { date: "2026-04-11", description: "Intraocular lens", quantity: 1, unit_price: 21000, amount: 21000 },
            { date: "2026-04-11", description: "Pharmacy and consumables", quantity: 1, unit_price: 2200, amount: 2200 }
          ],
          subtotal: 61700,
          tax: 0,
          discount: 1700,
          insurance_payment: 50000,
          total_amount: 60000,
          patient_responsibility: 10000,
          payment_method: "Insurer settlement and cash",
          extra_fields: {
            daycare: true
          }
        }
      },
      errors: [],
      processing_summary: {
        total_pages: 4,
        demo: true
      }
    }
  }
];

type Issue = "missing_policy" | "missed_charge" | "duplicate" | "misread_date" | "other_patient" | "unreadable_page" | "failed" | "misread_diagnosis";
type Decision = "approved" | "rejected" | "corrected";
type Charge = [day: number, description: string, quantity: number, unitPrice: number];
type Case = { diagnosis: string; treatment: string; followUp: string; nights: number; surgical?: boolean; charges: Charge[] };

/** Illnesses with the treatment, stay and private-hospital charges that go with them. Room, visits and registration are added per claim. */
const cases = {
  gastroenteritis: { diagnosis: "Acute gastroenteritis with moderate dehydration", treatment: "IV fluids, antiemetics and electrolyte correction.", followUp: "Soft diet; review after 5 days.", nights: 2, charges: [[0, "Blood count, electrolytes and stool test", 1, 2350], [2, "Medicines and IV fluids", 1, 4680]] },
  pneumonia: { diagnosis: "Community-acquired pneumonia, right lower lobe", treatment: "IV antibiotics, nebulisation and oxygen for the first day.", followUp: "Repeat chest X-ray after 2 weeks.", nights: 4, charges: [[0, "Blood count, CRP and culture", 1, 3950], [0, "Chest X-ray", 2, 650], [1, "Nebulisation", 6, 180], [4, "Medicines and IV antibiotics", 1, 11240]] },
  dengue: { diagnosis: "Dengue fever with thrombocytopenia", treatment: "IV fluids, antipyretics and daily platelet monitoring. No transfusion needed.", followUp: "Repeat platelet count after 3 days.", nights: 4, charges: [[0, "Dengue NS1 and IgM", 1, 1900], [1, "Daily platelet count", 4, 350], [4, "Medicines and IV fluids", 1, 6120]] },
  typhoid: { diagnosis: "Enteric fever, blood culture positive", treatment: "IV ceftriaxone for 5 days, then oral antibiotics.", followUp: "Finish the oral antibiotics; review after 7 days.", nights: 5, charges: [[0, "Blood culture and liver function tests", 1, 3400], [5, "Medicines and IV antibiotics", 1, 9860]] },
  asthma: { diagnosis: "Acute exacerbation of bronchial asthma", treatment: "Nebulised bronchodilators, IV then oral steroids.", followUp: "Continue the inhaler; chest clinic after 1 week.", nights: 3, charges: [[0, "Arterial blood gas and chest X-ray", 1, 2250], [1, "Nebulisation", 8, 180], [3, "Medicines and inhalers", 1, 5430]] },
  pyelonephritis: { diagnosis: "Acute pyelonephritis, left kidney", treatment: "IV antibiotics guided by urine culture.", followUp: "Repeat urine culture after 2 weeks.", nights: 3, charges: [[0, "Urine culture and renal function tests", 1, 2150], [0, "Abdominal ultrasound", 1, 1600], [3, "Medicines and IV antibiotics", 1, 7920]] },
  cellulitis: { diagnosis: "Cellulitis of the left leg with type 2 diabetes", treatment: "IV antibiotics, limb elevation and insulin adjustment.", followUp: "Daily dressing; review after 5 days.", nights: 4, charges: [[0, "Blood count, HbA1c and wound culture", 1, 3150], [1, "Dressing", 4, 450], [4, "Medicines and IV antibiotics", 1, 9380]] },
  hypertension: { diagnosis: "Hypertensive urgency", treatment: "Oral antihypertensives adjusted under monitoring. No organ damage found.", followUp: "Home blood pressure chart; review after 1 week.", nights: 2, charges: [[0, "ECG and echocardiogram", 1, 2900], [0, "Renal function and lipid profile", 1, 1450], [2, "Medicines", 1, 1860]] },
  ureteric_stone: { diagnosis: "Left ureteric calculus, 8 mm", treatment: "Ureteroscopic laser lithotripsy with DJ stent.", followUp: "Stent removal after 2 weeks.", nights: 2, surgical: true, charges: [[0, "CT KUB and blood tests", 1, 5200], [1, "Ureteroscopy with laser lithotripsy", 1, 46000], [1, "Operation theatre and anaesthesia", 1, 14500], [1, "DJ stent", 1, 3200], [2, "Medicines and consumables", 1, 6450]] },
  gallstones: { diagnosis: "Symptomatic gallstone disease", treatment: "Laparoscopic cholecystectomy without complications.", followUp: "Suture review after 8 days.", nights: 2, surgical: true, charges: [[0, "Ultrasound and pre-operative tests", 1, 4350], [1, "Laparoscopic cholecystectomy", 1, 48000], [1, "Operation theatre and anaesthesia", 1, 16500], [2, "Medicines and consumables", 1, 9780]] },
  hernia: { diagnosis: "Right inguinal hernia", treatment: "Laparoscopic mesh repair.", followUp: "No heavy lifting for 6 weeks; review after 8 days.", nights: 2, surgical: true, charges: [[0, "Pre-operative tests", 1, 2900], [1, "Laparoscopic hernia repair", 1, 42000], [1, "Operation theatre and anaesthesia", 1, 15000], [1, "Polypropylene mesh", 1, 11500], [2, "Medicines and consumables", 1, 6840]] },
  meniscus: { diagnosis: "Medial meniscus tear, right knee", treatment: "Arthroscopic partial meniscectomy.", followUp: "Physiotherapy from day 3; review after 10 days.", nights: 2, surgical: true, charges: [[0, "Pre-operative tests", 1, 2900], [1, "Knee arthroscopy with meniscectomy", 1, 56000], [1, "Operation theatre and anaesthesia", 1, 18000], [2, "Medicines and consumables", 1, 8260], [2, "Knee brace", 1, 2400]] },
  wrist_fracture: { diagnosis: "Displaced fracture of the left distal radius", treatment: "Open reduction and internal fixation with a locking plate.", followUp: "Suture removal after 12 days; X-ray after 4 weeks.", nights: 2, surgical: true, charges: [[0, "Wrist X-ray and blood tests", 1, 2600], [1, "Open reduction and plate fixation", 1, 38000], [1, "Operation theatre and anaesthesia", 1, 14000], [1, "Locking plate and screws", 1, 19500], [2, "Medicines and consumables", 1, 6120]] },
} satisfies Record<string, Case>;

const hospitals = [
  { code: "CCH", name: "CityCare Multi Speciality Hospital", city: "Pune", physician: "Dr. Neha Rao", surgeon: "Dr. Sandeep Joglekar", ward: 3200, visit: 900, registration: 950 },
  { code: "SMC", name: "Sunrise Medical Centre", city: "Ahmedabad", physician: "Dr. Sameer Kulkarni", surgeon: "Dr. Hetal Trivedi", ward: 2500, visit: 700, registration: 500 },
  { code: "MLH", name: "MetroLife Hospital", city: "Mumbai", physician: "Dr. Farah Contractor", surgeon: "Dr. Anil Prabhu", ward: 4200, visit: 1200, registration: 1200 },
  { code: "GMI", name: "Greenfield Medical Institute", city: "Bengaluru", physician: "Dr. Kavya Shenoy", surgeon: "Dr. Mohan Hegde", ward: 3600, visit: 1000, registration: 850 },
  { code: "LHC", name: "Lotus Health Centre", city: "Kochi", physician: "Dr. Thomas Kurian", surgeon: "Dr. Lakshmi Nambiar", ward: 2800, visit: 800, registration: 600 },
];

type Row = { name: string; born: string; gender: "Female" | "Male"; hospital: number; illness: keyof typeof cases; type: "cashless" | "reimbursement"; uploaded: number; issue?: Issue; billedTo?: string; decision?: Decision; note?: string };
/** Newest first. `uploaded` is how many days ago the claim arrived. */
const rows: Row[] = [
  { name: "Ishaan Kapoor", born: "1996-08-21", gender: "Male", hospital: 4, illness: "gastroenteritis", type: "cashless", uploaded: 0 },
  { name: "Mira Nair", born: "1988-03-09", gender: "Female", hospital: 0, illness: "pneumonia", type: "cashless", uploaded: 0, issue: "missed_charge" },
  { name: "Dev Patel", born: "1979-12-02", gender: "Male", hospital: 1, illness: "ureteric_stone", type: "reimbursement", uploaded: 0, issue: "missing_policy" },
  { name: "Anika Sen", born: "2001-05-17", gender: "Female", hospital: 2, illness: "dengue", type: "reimbursement", uploaded: 1, issue: "unreadable_page" },
  { name: "Ritika Bose", born: "1983-10-30", gender: "Female", hospital: 3, illness: "gallstones", type: "cashless", uploaded: 1 },
  { name: "Arjun Rao", born: "1992-01-25", gender: "Male", hospital: 4, illness: "asthma", type: "cashless", uploaded: 1, issue: "duplicate" },
  { name: "Priya Menon", born: "1990-07-14", gender: "Female", hospital: 0, illness: "pyelonephritis", type: "reimbursement", uploaded: 2, issue: "misread_date" },
  { name: "Nikhil Verma", born: "1987-04-06", gender: "Male", hospital: 1, illness: "typhoid", type: "reimbursement", uploaded: 2, issue: "failed" },
  { name: "Sara Dsouza", born: "1994-09-11", gender: "Female", hospital: 2, illness: "wrist_fracture", type: "reimbursement", uploaded: 3, issue: "other_patient", billedTo: "Sandra Dsouza" },
  { name: "Vikram Sethi", born: "1968-02-19", gender: "Male", hospital: 3, illness: "hypertension", type: "cashless", uploaded: 3 },
  { name: "Leena Thomas", born: "1975-06-28", gender: "Female", hospital: 4, illness: "gallstones", type: "cashless", uploaded: 4, decision: "approved", note: "Compared with the hospital bill. No changes." },
  { name: "Manav Bhat", born: "1999-11-08", gender: "Male", hospital: 0, illness: "meniscus", type: "cashless", uploaded: 4, issue: "missed_charge" },
  { name: "Tara Khanna", born: "1986-04-23", gender: "Female", hospital: 1, illness: "typhoid", type: "reimbursement", uploaded: 6 },
  { name: "Omar Qureshi", born: "1963-08-15", gender: "Male", hospital: 2, illness: "hernia", type: "cashless", uploaded: 6, decision: "approved", note: "Compared with the hospital bill. No changes." },
  { name: "Diya Shah", born: "2003-01-12", gender: "Female", hospital: 3, illness: "dengue", type: "cashless", uploaded: 7, issue: "missing_policy" },
  { name: "Rahul Nanda", born: "1981-05-04", gender: "Male", hospital: 4, illness: "pneumonia", type: "cashless", uploaded: 8, issue: "duplicate", decision: "approved", note: "The hospital confirmed that both nebulisation sessions were given." },
  { name: "Meera Pillai", born: "1970-12-19", gender: "Female", hospital: 0, illness: "cellulitis", type: "cashless", uploaded: 9 },
  { name: "Kunal Desai", born: "1985-09-27", gender: "Male", hospital: 1, illness: "gastroenteritis", type: "reimbursement", uploaded: 9, issue: "other_patient", billedTo: "Kunal Deshpande", decision: "rejected", note: "The hospital bill belongs to another patient." },
  { name: "Zoya Mirza", born: "1997-03-31", gender: "Female", hospital: 2, illness: "pyelonephritis", type: "cashless", uploaded: 11, issue: "misread_diagnosis", decision: "corrected", note: "Diagnosis corrected from the discharge summary." },
  { name: "Aditya Jain", born: "1978-07-22", gender: "Male", hospital: 3, illness: "ureteric_stone", type: "cashless", uploaded: 12 },
];
/** Days since upload and days from discharge to upload, for the three claims above. */
const curatedDates = [[2, 1], [5, 9], [10, 1]];

const isoDate = (now: Date, daysBefore: number) => new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - daysBefore)).toISOString().slice(0, 10);

const pad = (value: number) => String(value).padStart(2, "0");
const pageOf: Record<string, number> = { identity: 1, discharge_summary: 2, itemized_bill: 3 };

/** Links every extracted value to the page that shows it. */
function evidence(data: Record<string, unknown>): Record<string, FieldEvidence> {
  const found: Record<string, FieldEvidence> = {};
  const add = (path: string, page: number, value: unknown) => {
    if (value === null || value === undefined || typeof value === "object") return;
    found[path] = { source_page: page, supporting_text: `${fieldLabel(path)}: ${value}`, verification: "text_match", method: "sample", confidence: null };
  };
  for (const [section, page] of Object.entries(pageOf)) {
    for (const [name, value] of Object.entries(getRecord(data[section]))) {
      if (Array.isArray(value)) value.forEach((item, index) => Object.entries(getRecord(item)).forEach(([key, inner]) => add(`${section}.${name}.${index}.${key}`, page, inner)));
      else add(`${section}.${name}`, page, value);
    }
  }
  return found;
}

function generated(row: Row, index: number, now: Date): SampleClaim {
  const { name, issue, decision, type, uploaded } = row;
  const serial = index + 4;
  const slug = name.toLowerCase().replaceAll(" ", "-");
  const illness: Case = cases[row.illness];
  const hospital = hospitals[row.hospital];
  // Cashless papers arrive the day after discharge; patients who paid first claim one to two weeks later.
  const admitted = uploaded + (type === "cashless" ? 1 : 7 + (serial % 8)) + illness.nights;
  const day = (offset: number) => isoDate(now, admitted - offset);
  const line = ([offset, description, quantity, unit_price]: Charge) => ({ date: day(offset), description, quantity, unit_price, amount: quantity * unit_price });
  const lines = [
    line([0, "Registration and admission", 1, hospital.registration]),
    line([0, illness.surgical ? "Semi-private room and nursing" : "Ward bed and nursing", illness.nights, illness.surgical ? hospital.ward + 1000 : hospital.ward]),
    line([0, illness.surgical ? "Surgeon and physician visits" : "Physician visits", illness.nights + 1, hospital.visit]),
    ...illness.charges.map(line),
  ];
  if (issue === "duplicate") lines.push({ ...lines.find(({ description }) => description === "Nebulisation")! });
  const missedCharge = issue === "missed_charge" ? { date: day(0), description: "Ambulance", amount: 1500 } : undefined;
  const total = lines.reduce((sum, charge) => sum + charge.amount, missedCharge?.amount ?? 0);
  // Registration is not payable by the insurer. For a reimbursement the patient has paid the whole bill.
  const insurerPays = type === "cashless" ? total - hospital.registration : 0;
  const policyNumber = `${serial % 2 ? "CBA" : "NHI"}-${481200 + serial * 137}-0${1 + (serial % 3)}`;
  const job: ClaimJob = {
    job_id: `demo-${slug}`, tenant_id: "sample", claim_id: `CLM-DEMO-${1000 + serial}`, filename: `${slug}-${type}.pdf`,
    status: issue === "failed" ? "failed" : issue === "unreadable_page" ? "partial" : "succeeded",
    error: issue === "failed" ? "Processing deadline exceeded." : null,
    created_at: "", updated_at: "", page_count: 4, file_size_bytes: 640000 + serial * 24576,
  };
  if (issue === "failed") return { job, result: null };
  const extracted_data = {
    identity: {
      patient_name: name, policy_number: issue === "missing_policy" ? null : policyNumber,
      insurance_provider: serial % 2 ? "CareBridge Assurance" : "Northstar Health Insurance", date_of_birth: row.born, gender: row.gender,
      contact_number: `9${serial % 10}XXXXXX${pad((serial * 37) % 100)}`, extra_fields: { claim_type: type },
    },
    discharge_summary: {
      hospital_name: `${hospital.name}, ${hospital.city}`, admission_date: issue === "misread_date" ? day(illness.nights + 2) : day(0), discharge_date: day(illness.nights),
      final_diagnosis: issue === "misread_diagnosis" ? "Acute pyelonephritis, right kidney" : illness.diagnosis,
      attending_physician: illness.surgical ? hospital.surgeon : hospital.physician, treatment_summary: illness.treatment, condition_at_discharge: "Stable", follow_up_instructions: illness.followUp,
    },
    itemized_bill: {
      bill_number: `${hospital.code}-IP-${3100 + serial * 43}`, bill_date: day(illness.nights), hospital_name: `${hospital.name}, ${hospital.city}`, patient_name: row.billedTo ?? name,
      currency: "INR", line_items: lines, tax: 0, discount: 0, total_amount: total, insurance_payment: insurerPays, patient_responsibility: total - insurerPays,
    },
  };
  const findings = findProblems(extracted_data);
  job.review_required = findings.length > 0 && !decision;
  job.review_decision = decision ?? null;
  return {
    job,
    result: {
      claim_id: job.claim_id, status: issue === "unreadable_page" ? "partial" : findings.length ? "needs_review" : "success",
      page_classification: ["claim_forms", "discharge_summary", "itemized_bill", "cash_receipt"].map((document_type, page_number) => ({ page_number, document_type })),
      extracted_data, field_evidence: evidence(extracted_data), validation_findings: findings,
      errors: issue === "unreadable_page" ? ["The receipt on page 4 could not be read. The other pages were extracted."] : [],
      processing_summary: { total_pages: 4, demo: true },
    },
    review: decision ? {
      version: 1, result_version: 1, job_id: job.job_id, tenant_id: "sample", status: decision, reviewer: "Asha Kulkarni", notes: row.note ?? "",
      corrected_data: issue === "misread_diagnosis" ? { discharge_summary: { final_diagnosis: illness.diagnosis } } : {},
      acknowledged_findings: findings.map(({ id }) => id), validation_findings: findings, updated_at: "",
    } : undefined,
    printed: {
      policyNumber: issue === "missing_policy" ? policyNumber : undefined, admissionDate: issue === "misread_date" ? day(0) : undefined,
      diagnosis: issue === "misread_diagnosis" ? illness.diagnosis : undefined, missedCharge,
    },
  };
}

/** Moves every date in a value by the same number of days. */
function shiftDates<T>(value: T, days: number): T {
  return JSON.parse(JSON.stringify(value), (key, item) => key !== "date_of_birth" && typeof item === "string" && /^\d{4}-\d\d-\d\d$/.test(item)
    ? new Date(Date.parse(item) + days * 86_400_000).toISOString().slice(0, 10) : item);
}

function curatedClaim({ job, result }: SampleClaim, index: number, now: Date): SampleClaim {
  const [uploaded, afterDischarge] = curatedDates[index];
  const discharged = getRecord(result!.extracted_data.discharge_summary).discharge_date as string;
  const dated = shiftDates(result!, Math.round((Date.parse(isoDate(now, uploaded + afterDischarge)) - Date.parse(discharged)) / 86_400_000));
  return { job, result: { ...dated, field_evidence: evidence(dated.extracted_data) } };
}

/** The claim on the landing page. It has a real PDF, so its page images are shown. */
const withPdf: SampleClaim = {
  job: {
    job_id: "demo-aarya-mehta-pdf", tenant_id: "sample", claim_id: fixture.result.claim_id, filename: fixture.filename, status: "succeeded",
    created_at: "", updated_at: "", page_count: fixture.pages.length, file_size_bytes: 48000,
  },
  result: {
    ...fixture.result, page_classification: fixture.result.page_classification.map((page) => ({ ...page, page_number: page.page_number - 1 })),
    field_evidence: { ...evidence(fixture.result.extracted_data), ...fixture.result.field_evidence },
  },
  images: fixture.pages.map(({ title, preview }) => ({ title, src: preview })),
};

/** Stays are dated from `now`, so the demo never shows claims filed months after discharge. */
const buildClaims = (now: Date): SampleClaim[] => [withPdf, ...rows.map((row, index) => generated(row, index, now)), ...curated.map((claim, index) => curatedClaim(claim, index, now))];
const daysAgo = [0, ...rows.map(({ uploaded }) => uploaded), ...curatedDates.map(([uploaded]) => uploaded)];

/** For places that show no dates, such as the landing page, which is rendered ahead of time. */
export const sampleClaims = buildClaims(new Date(2026, 11, 1));

/** A private copy of the claims, dated so that the newest arrived shortly before `now`. */
export function datedSampleClaims(now: Date): SampleClaim[] {
  return structuredClone(buildClaims(now)).map((claim, index) => {
    const created = new Date(now.getTime() - daysAgo[index] * 86_400_000 - (index * 7 + 4) * 60_000);
    claim.job.created_at = created.toISOString();
    claim.job.updated_at = new Date(created.getTime() + 95_000).toISOString();
    if (claim.review) claim.review.updated_at = claim.job.updated_at = new Date(Math.min(created.getTime() + 5 * 3_600_000, now.getTime() - 60_000)).toISOString();
    return claim;
  }).sort((a, b) => b.job.created_at.localeCompare(a.job.created_at));
}
