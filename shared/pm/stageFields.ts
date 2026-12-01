/**
 * Onboarding one screen: which fields each stage holds (mrg-onboarding-unit-one-screen.html). One list for the admin
 * engine (rendering, counts) and the server (Submit stage checks the same required fields).
 *
 * Field: [key, label, type, opts]. Stored in onboarding_unit_fields as "<stage>.<key>" → {v}; section meta
 * "sec:<stage>:<i>" → {na, note}. Types that aren't stored there: upload (unit docs tagged field:<stage>.<key>),
 * sourcing and calc (furniture lines), stravo and owner (read from the cleaner app), panel (procurement, go-live),
 * approval (the stage approval itself, never counted), platforms (Software Setup).
 */
export type FieldOpts = {
  opt?: 1; pdf?: 1; multi?: 1; panel?: "procurement" | "golive"; ph?: string; mode?: string; o?: string[];
  /** Only shown and counted when this holds for the unit ("officeLines": some lines were delivered to the office). */
  when?: "officeLines";
};
export type Field = [string, string, string, FieldOpts?];
export type FieldGroup = { t: string; f: Field[] };
export type Platform = [string, string, string, string, string[]];

export const FS: Record<string, FieldGroup[]> = {
  audit: [
    {t:'Onboarder visit 1', f:[['visit_date','Visit date','date'],['visit_who','Onboarder','person']]},
    {t:'Audit in the cleaner app', f:[['prog','Audit progress','stravo'],['rooms','Intake by room','stravo']]},
    {t:'Audit report', f:[['report','Audit report PDF','upload',{pdf:1}]]},
    {t:'Review', f:[['review','Ryan or Shane','approval']]},
  ],
  furniture: [
    {t:'Room illustrations', f:[['ill','Illustrations','upload',{multi:1}]]},
    {t:'Sourcing list', f:[['src','Lines','sourcing'],['tot','Total vs budget','calc']]},
    {t:'Furniture report', f:[['report','Furniture report PDF','upload',{pdf:1}]]},
    {t:'Internal approval', f:[['review','Ryan or Shane','approval']]},
  ],
  client: [
    {t:'Plan for the client', f:[['plan','Furniture plan PDF','upload',{pdf:1}],['lines','Ryan’s line approvals','calc']]},
    {t:'Sent to client', f:[['sent','Sent to client','marked']]},
    {t:'Client response', f:[['resp','Owner report','owner'],['auth','Card authorized','owner']]},
  ],
  procurement: [
    {t:'Procurement', f:[['orders','Orders and invoice','panel',{panel:'procurement'}]]},
  ],
  install: [
    {t:'Pickup from the office', f:[['pickup','Picked up','text',{ph:'What, who and when',when:'officeLines'}]]},
    {t:'Install in the cleaner app', f:[['inst','Install status','stravo'],['refs','Reference photos','stravo']]},
    {t:'First turnover', f:[['cleaner','Cleaner','person'],['cleaner_contact','Cleaner contact','text',{mode:'tel'}]]},
    {t:'Final walkthrough', f:[['walk','Walkthrough','byDate']]},
  ],
  live: [
    {t:'Go-live check', f:[['check','Go-live check and sign-off','panel',{panel:'golive'}]]},
    {t:'Launch', f:[['live_date','Live date','date'],['channels','Channels live','calc'],['ical','iCal sync and first cleaning','stravo']]},
    {t:'Client notified', f:[['notified','Go-live summary sent','marked']]},
  ],
  photo: [
    {t:'Shoot', f:[['shoot_date','Shoot date','date'],['photographer','Photographer','person']]},
    {t:'Photos', f:[['link','Photos','link'],['uploaded','Edited and uploaded','date']]},
  ],
  app: [
    {t:'Onboarder visit 2', f:[['visit_date','Visit date','date'],['visit_who','Onboarder','person']]},
    {t:'Set up in the cleaner app', f:[['spots','Spots','stravo'],['inv','Inventory items with thresholds','stravo'],['mnt','Maintenance checks','stravo'],['clips','Guide clips','stravo']]},
    {t:'Guide clips', f:[['clips_rev','Reviewed and published','byDate']]},
  ],
  benchmark: [
    {t:'Revenue history', f:[['source','Source','text']]},
    {t:'Monthly benchmarks', f:[['months','12 monthly benchmarks','months']]},
    {t:'Confirmed', f:[['confirmed','Confirmed by','byDate']]},
  ],
  software: [
    {t:'Platforms', f:[['platforms','Platforms','platforms']]},
  ],
};
export const PLATS: Platform[] = [
  ['airbnb','Airbnb','Listing URL','link',['Photos','Title','House rules','Pricing','Stay settings']],
  ['hosp','Hospitable','Property ID','text',['Owner accepted','Messaging templates','Review templates']],
  ['booking','Booking.com','Status','text',[]],
  ['vrbo','VRBO','Owner authorized','date',[]],
  ['pricelabs','PriceLabs','Base and min price','text',['Orphan days']],
  ['fees','Cleaning fees','All channels','text',[]],
  ['guide','Guidebook','URL','link',[]],
  ['test','Test booking','Result','text',[]],
];
export const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
