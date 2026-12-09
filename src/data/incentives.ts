// EV incentives dataset + lookups — shared by the Rebates & Incentives page and
// the EV-vs-Gas calculator's "typical incentives" panel. Curated set mirroring
// electricforall.org and public program data; amounts are typical maximums,
// always verify on the official program page.

import { incentiveWindow, todayIso } from "@/lib/incentive-window";
import { utilityServesZip, servingUtilityFor, type UtilityKey } from "@/data/utility-territory";

export type CatKey = "vehicle" | "charging" | "electricity" | "perks";

export interface Incentive {
  name: string;
  jurisdiction: string;
  amount?: string;
  income?: boolean;
  used?: boolean;
  /**
   * The programme pays for a SECOND-HAND car only, so it is not on offer to
   * someone buying new. `used` alone does not say that — MyFirstEV pays $3,500
   * on a new ZEV and $1,750 on a used one, and is marked `used` too.
   */
  usedOnly?: boolean;
  desc: string;
  link: string;
  // Program window + status, from the site_incentives columns added in 0014.
  // ISO calendar dates ("2026-11-04"), never parsed into a Date — see
  // lib/incentive-window.ts. The curated entries below leave these undefined:
  // they are CMS-authored freshness data, and undefined simply means "no claim",
  // which renders exactly as the page does today.
  /** First day the program applies. Undefined = no published start date. */
  validFrom?: string;
  /** Last day it applies, inclusive. Undefined = open-ended, NOT expired. */
  validTo?: string;
  /** Short public banner, e.g. "Waitlist — funds depleted". */
  statusNote?: string;
  /**
   * Who can actually claim it. Undefined means a private buyer can — that is
   * the overwhelming majority, so it stays the default and no existing entry
   * needs touching.
   *
   * This exists because the calculator's panel ranked every programme in a
   * state by dollar value and put the biggest at the top. In Georgia the
   * biggest is a $30,000 cap on commercial charger construction, so a private
   * buyer comparing two sedans was shown "Typical incentives in Georgia — up
   * to $30,000" above a break-even that assumed none of it.
   */
  audience?: "consumer" | "business";
  /**
   * The utility whose customers can claim it, for programmes that are not open
   * to a whole state.
   *
   * Without this the page went by state alone, so a downtown Los Angeles ZIP was
   * offered five PG&E rebates — PG&E's territory stops at Bakersfield — and none
   * of the LADWP ones it could actually use.
   */
  utility?: UtilityKey;
}

// Federal / nationwide programs — merged into every ZIP's results.
// (The Alternative Fuel Vehicle Refueling Property Credit / Section 30C was
// removed after it sunset on June 30, 2026.)
export const FEDERAL: Partial<Record<CatKey, Incentive[]>> = {};

// State / local programs stacked on top of federal. Region-specific, mirroring electricforall.org.
export const STATE_INCENTIVES: Record<string, Partial<Record<CatKey, Incentive[]>>> = {
  CA: {
    vehicle: [
      {
        name: "MyFirstEV",
        jurisdiction: "California Incentive",
        amount: "$3,500 new / $1,750 used",
        used: true,
        desc: "A point-of-sale rebate for Californians buying or leasing their first zero-emission vehicle: $3,500 off a new ZEV with an MSRP up to $50,000, or $1,750 off a used ZEV sold for up to $25,000. It comes off the price at the dealership, so there is no tax return to wait for and nothing to mail in, and there is no income cap. The state's $135.5 million is matched dollar for dollar by the participating automakers, and the funding is finite — the rebate lasts while it does. Hyundai, Lucid and Tesla offered it first, with Chevrolet, Ford, Kia and Rivian following, then Toyota, Lexus, Honda and Subaru.",
        link: "https://ww2.arb.ca.gov/myfirstev",
      },
      {
        name: "Vehicle Retirement Consumer Assistance Program",
        jurisdiction: "California Incentive",
        amount: "$1,350 - $2,000",
        used: true,
        desc: "The Consumer Assistance Program provides $1,350 to $2,000 to support the retirement of old, polluting vehicles. Dealer registration is not required to be eligible for the incentive.",
        link: "https://bar.ca.gov/cap/retirement",
      },
      {
        name: "Clean Cars for All",
        jurisdiction: "California Incentive",
        amount: "Up to $12,000",
        income: true,
        used: true,
        statusNote: "Limited funding — backup list",
        desc: "Clean Cars For All (CCFA) provides incentives to lower-income California drivers to scrap their older, high-polluting car and replace it with a zero- or near-zero emission replacement. Cannot be stacked with the Clean Vehicle Assistance Program. Dealer registration is required.",
        link: "https://www.baaqmd.gov/funding-and-incentives/residents/clean-cars-for-all/program-overview",
      },
      {
        name: "Driving Clean Assistance Program / Clean Cars 4 All",
        jurisdiction: "California Incentive",
        amount: "Up to $12,000",
        income: true,
        used: true,
        desc: "DCAP provides incentives for eligible low-income consumers to purchase or lease new or used clean vehicles — up to $12K to those in disadvantaged communities who scrap an older vehicle ($10K outside DACs). Also provides low-interest loans up to $45K capped at 8%. Dealer registration is required.",
        link: "https://drivingcleanca.org/",
      },
      {
        name: "Ride and Drive Clean",
        jurisdiction: "California Incentive",
        desc: "Ride and Drive Clean is here to help you save time, money, and the planet. With Exclusive EV Discounts, take advantage of savings on EVs and a no-hassle car buying experience. All vehicles must be purchased before May 31st, 2026.",
        link: "https://rideanddriveclean.org/ev-discounts-spring-2026/",
      },
      {
        name: "Used EV Rebate",
        jurisdiction: "LADWP Incentive", utility: "ladwp",
        amount: "$1,500 - $4,000",
        income: true,
        used: true, usedOnly: true,
        desc: "LADWP customers can claim $1,500 toward a qualified used electric vehicle, rising to $4,000 for customers enrolled in the EZ-SAVE or Lifeline low-income programs. Both all-electric and plug-in hybrid used vehicles qualify.",
        link: "https://www.ladwp.com/residential-services/programs-and-rebates-residential/electric-vehicles-evs",
      },
      {
        name: "Pre-Owned Electric Vehicle Rebate Program",
        jurisdiction: "PG&E Incentive", utility: "pge",
        amount: "$4,000 (income-qualified)",
        income: true,
        used: true, usedOnly: true,
        statusNote: "Standard $1,000 rebate closed",
        desc: "Income-qualified PG&E customers can receive $4,000 toward the purchase or lease of a pre-owned (used) EV. The standard $1,000 rebate closed to new applications on November 11, 2026. Dealer registration is not required to be eligible for the incentive.",
        link: "https://evrebates.pge.com/",
      },
    ],
    charging: [
      {
        name: "PACE Loss Reserve Program",
        jurisdiction: "California Incentive",
        desc: "Administered by CAEATFA, the PACE Loss Reserve Program supports PACE financing for energy/water efficiency and clean-energy home improvements. Property owners in a PACE-designated area can finance improvements without a down payment, repaid through their property tax bills.",
        link: "https://www.treasurer.ca.gov/caeatfa/pace/index.asp",
      },
      {
        name: "EV Rate Discount",
        jurisdiction: "LADWP Incentive", utility: "ladwp",
        amount: "$0.025/kWh",
        desc: "A $0.025 per kWh discount on base-period charging for LADWP customers on a Time-of-Use rate. The charger must be separately metered from the main meter. $10/month minimum charge applies, with no service charge and no ESA adjustment factor on the EV rate.",
        link: "https://www.ladwp.com/residential-services/programs-and-rebates-residential/electric-vehicles-evs",
      },
      {
        name: "Home EV Charger Rebate",
        jurisdiction: "LADWP Incentive", utility: "ladwp",
        amount: "Up to $1,750",
        income: true,
        desc: "LADWP pays $1,000 toward a qualified Level 2 home charger, plus $500 for customers on the Lifeline or EZ-SAVE assistance programs and $250 for a dedicated EV sub-meter, which can be added to the same application.",
        link: "https://www.ladwp.com/residential-services/programs-and-rebates-residential/electric-vehicles-evs",
      },
      {
        name: "CCFA Charger Rebate",
        jurisdiction: "California Incentive",
        amount: "Up to $2,000",
        desc: "CCFA offers up to $2,000 for a Level 2 home charger installation and up to $1,000 for a Level 2 portable charger for your new, used, or leased PHEV or BEV. Funding is first come, first served. Approval required before installation.",
        link: "https://www.baaqmd.gov/funding-and-incentives/residents/clean-cars-for-all/resources/charging-your-ev",
      },
      {
        name: "Residential EV Charging Rebate",
        jurisdiction: "PG&E Incentive", utility: "pge",
        amount: "Up to 50% of charger cost; up to $5,000 income-qualified",
        income: true,
        desc: "PG&E rebates up to 50% of the price of one approved EV charger. Income-qualified customers can get Rebate Plus instead: up to $2,000 toward a charger installation, or up to $5,000 for a panel upgrade plus charger. It replaced the earlier Residential Charging Solutions rebate.",
        link: "https://www.pge.com/en/clean-energy/electric-vehicles/getting-started-with-electric-vehicles/residential-electric-vehicle-charging-rebate.html",
      },
      {
        name: "Residential Vehicle-to-Everything (V2X) Pilot",
        jurisdiction: "PG&E Incentive", utility: "pge",
        amount: "Up to $4,500",
        validTo: "2027-06-30",
        desc: "The V2X Pilot helps PG&E and customers leverage bidirectional charging. In exchange for allowing PG&E to observe the technology during a grid outage, enrollees are compensated with up to $4,500 in upfront incentives. Requires standard split-phase 240v service, a qualifying vehicle and charger, and enrollment in group A.5 of the Emergency Load Reduction Program (ELRP). Enrollment is first come, first served and closes June 30, 2027.",
        link: "https://www.pge.com/en/clean-energy/electric-vehicles/getting-started-with-electric-vehicles/vehicle-to-everything-v2x-pilot-programs.html",
      },
    ],
    perks: [
      {
        name: "Old Car Buy Back Program",
        jurisdiction: "California Incentive",
        amount: "$2,000",
        desc: "The Bay Area Air Quality Management District Old Car Buy Back and Scrap Program will pay $2,000 for a qualified operating and registered 1998-and-older vehicle. A voluntary program that takes older vehicles off the road and dismantles them.",
        link: "https://www.baaqmd.gov/funding-and-incentives/residents/vehicle-buy-back-program",
      },
      {
        name: "Zero-Emission Assurance Project",
        jurisdiction: "California Incentive",
        amount: "Up to $7,500",
        income: true,
        desc: "The Zero-Emission Assurance Project (ZAP) assists Californians who purchased a used ZEV/NZEV through a CARB incentive program and suspect critical battery or fuel-cell components need major repair. Open to South Coast, San Joaquin Valley, Bay Area, and Sacramento Metro Districts.",
        link: "https://drivingcleanca.org/zap/",
      },
      {
        name: "Go Electric Incentive",
        jurisdiction: "National Uber Incentive",
        amount: "$4,000",
        statusNote: "Paused outside NYC and MA",
        desc: "Uber offers a $4,000 incentive for Uber Pro Diamond drivers who switch to an owned or personally leased battery electric vehicle, first come, first served. New applications are paused outside New York City and Massachusetts. Applicants must apply before switching and must not have previously owned/leased an EV on the Uber platform.",
        link: "https://www.uber.com/us/en/drive/services/electric/zero-emissions-incentive/",
      },
    ],
  },
  CO: {
    vehicle: [{
      name: "Colorado EV Tax Credit",
      jurisdiction: "Colorado Incentive",
      amount: "Up to $3,250",
      validTo: "2028-12-31",
      desc: "State income-tax credit for new EV purchases and leases, assignable at the dealer. In 2026 it is $750 for vehicles with an MSRP up to $80,000, plus $2,500 if the MSRP is under $35,000. From January 1, 2027 the base rises to $2,000 with a $50,000 MSRP cap, plus $2,500 under $40,000. The credit runs through tax year 2028.",
      link: "https://tax.colorado.gov/electric-vehicle-tax-credits",
    }],
  },
  NY: {
    vehicle: [{
      name: "Drive Clean Rebate",
      jurisdiction: "New York Incentive",
      amount: "Up to $2,000",
      desc: "Point-of-sale rebate at participating New York dealers on eligible new EVs.",
      link: "https://www.nyserda.ny.gov/All-Programs/Drive-Clean-Rebate",
    }],
  },
  NJ: {
    vehicle: [{
      name: "Charge Up New Jersey",
      jurisdiction: "New Jersey Incentive",
      amount: "Up to $4,000",
      desc: "Point-of-sale incentive on new EVs. New Jersey also exempts EV sales and leases from state sales tax.",
      link: "https://chargeup.njcleanenergy.com/",
    }],
  },
  MA: {
    vehicle: [{
      name: "MOR-EV Rebate",
      jurisdiction: "Massachusetts Incentive",
      amount: "Up to $6,000",
      income: true,
      desc: "Massachusetts rebate of $3,500 for new EVs, plus $1,500 MOR-EV+ for income-eligible buyers and $1,000 for trading in a qualifying vehicle.",
      link: "https://mor-ev.org/",
    }],
  },
  OR: {
    vehicle: [{
      name: "Oregon Clean Vehicle / Charge Ahead",
      jurisdiction: "Oregon Incentive",
      amount: "Up to $7,500",
      income: true,
      used: true,
      validTo: "2026-11-04",
      statusNote: "Rebates suspended; next window not announced",
      desc: "Standard rebate plus a Charge Ahead bonus for low- and moderate-income Oregonians buying new or used EVs. The last purchase window ran August 25 to November 4, 2026, and rebates were suspended on November 5 due to limited funding.",
      link: "https://evrebate.oregon.gov/",
    }],
  },
  IL: {
    vehicle: [{
      name: "Illinois EV Rebate",
      jurisdiction: "Illinois Incentive",
      amount: "$2,000 – $4,000",
      income: true,
      used: true,
      validTo: "2026-12-31",
      desc: "State rebate of $2,000 ($4,000 for low-income households) for new and used EV purchases by Illinois residents. Applications for the current cycle must be postmarked by December 31, 2026 and within 180 days of purchase, and it may close earlier if funds run out.",
      link: "https://epa.illinois.gov/topics/ceja/electric-vehicle-rebates.html",
    }],
  },
  GA: {
    charging: [
      {
        name: "Home Charger Rebate",
        jurisdiction: "Georgia Power Incentive",
        amount: "Up to $300",
        desc: "Residential customers can receive a rebate up to $300 for the purchase and installation of a qualifying Level 2 charger on a dedicated 208/240-volt circuit. Submit your rebate through the Georgia Power EV Rebates Portal within six months of installation.",
        link: "https://www.georgiapower.com/residential/save-money-and-energy/products-programs/electric-vehicles.html",
      },
      {
        name: "Instant Savings — Georgia Power Marketplace",
        jurisdiction: "Georgia Power Incentive",
        desc: "Find instant rebates on select Level 2 EV chargers when you buy through the Georgia Power Marketplace — the discount is applied at checkout, with no separate application needed.",
        link: "https://www.georgiapowermarketplace.com/",
      },
      {
        name: "Business EV Charger Rebate",
        jurisdiction: "Georgia Power Incentive",
        amount: "$250/kW (Level 2)",
        audience: "business",
        desc: "Commercial and multifamily-property accounts can claim $250 per kW for Level 2 chargers ($150 per kW for DC fast chargers), limited to 50% of total project cost. Available while funds last.",
        link: "https://www.georgiapower.com/business/products-programs/business-solutions/electric-transportation-business-programs/electric-vehicle-charger-rebate.html",
      },
      {
        name: "EV Charger Plus Rebate Program",
        jurisdiction: "Georgia Power Incentive",
        amount: "Up to $30,000",
        audience: "business",
        desc: "For larger commercial projects, Georgia Power covers up to 50% of total installation and equipment costs — capped at $30,000 per project or $60,000 per calendar year per customer.",
        link: "https://www.georgiapower.com/business/products-programs/business-solutions/electric-transportation-business-programs/electric-vehicle-charger-rebate.html",
      },
    ],
    electricity: [
      {
        name: "Overnight Advantage Rate Plan",
        jurisdiction: "Georgia Power Incentive",
        desc: "A special rate plan with exceptionally low Super Off-Peak rates from 11 p.m. to 7 a.m. — designed to minimize the cost of charging your EV at home. Rates are subject to Georgia Public Service Commission approval and may change.",
        link: "https://www.georgiapower.com/residential/save-money-and-energy/products-programs/electric-vehicles.html",
      },
    ],
  },
  DE: {
    vehicle: [{
      name: "Delaware Clean Vehicle Rebate Program (DECVRP)",
      jurisdiction: "Delaware Incentive",
      amount: "$1,000 – $2,500",
      used: true,
      desc: "Cash rebate for buying or leasing (at least 36 months) an eligible EV or plug-in hybrid. New BEVs under $40,000 base MSRP get $2,500, new BEVs $40,000 to $50,000 get $1,500, and new PHEVs under $50,000 get $1,000. Used BEVs priced at $40,000 or less get $2,500 and used PHEVs at $40,000 or less get $1,000, based on Kelley Blue Book Fair Purchase Price. Apply within 90 days of purchase.",
      link: "https://dnrec.delaware.gov/climate-coastal-energy/clean-transportation/vehicle-rebates",
    }],
    charging: [{
      name: "Energize Delaware Residential EVSE Rebate",
      jurisdiction: "Delaware Incentive",
      amount: "Up to 50% of cost (up to 90% income-eligible)",
      income: true,
      desc: "Rebate for a Level 2 home charger and its installation. Market-rate customers can get up to 50% of equipment and installation costs and income-eligible customers up to 90%. Apply within 60 days of installation.",
      link: "https://energizedelaware.org/residential/residential-electric-vehicles-charging/",
    }],
  },
  ME: {
    vehicle: [{
      name: "Efficiency Maine EV Rebate",
      jurisdiction: "Maine Incentive",
      amount: "$2,000 – $7,000",
      income: true,
      used: true,
      desc: "Rebate for income-eligible Maine residents buying, not leasing, a new or used battery electric vehicle: low income $7,000 new / $3,000 used, moderate income $5,000 new / $2,000 used. Low income means a household member is on MaineCare, HEAP, SNAP or TANF; moderate income means AGI under $70,000 (single) or $100,000 (joint). Plug-in hybrids do not qualify, used vehicles must be model year 2020 or newer, and you must get an income verification letter before buying and install a Wi-Fi off-peak charger within 90 days.",
      link: "https://www.efficiencymaine.com/electric-vehicle-incentives-for-low-and-moderate-income/",
    }],
  },
  MD: {
    vehicle: [{
      name: "Maryland Excise Tax Credit for Plug-In Electric and Fuel Cell Vehicles",
      jurisdiction: "Maryland Incentive",
      amount: "Up to $3,000 excise tax credit",
      validTo: "2027-06-30",
      desc: "Credit against Maryland's vehicle excise (titling) tax for a new zero-emission plug-in electric vehicle (battery of at least 5.0 kWh) or fuel cell vehicle with a base purchase price of $50,000 or less, titled for the first time before July 1, 2027 and registered in Maryland. Limited to one vehicle per individual and subject to available funding; the MVA administers it.",
      link: "https://mgaleg.maryland.gov/mgawebsite/Laws/StatuteText?article=gtr&section=13-815&enactments=false",
    }],
    charging: [{
      name: "Maryland Residential EVSE Rebate Program",
      jurisdiction: "Maryland Incentive",
      amount: "Up to $700",
      validTo: "2027-05-31",
      desc: "Maryland Energy Administration rebate of 50% of eligible costs, up to $700, for a Level 2 home charger for Maryland residential households. Buy and install the charger, pay in full, then apply through the My MEA portal. Funds are first-come, first-served and MEA may close the portal early if the budget is used up.",
      link: "https://energy.maryland.gov/transportation/Pages/incentives_evserebate.aspx",
    }],
  },
  NM: {
    vehicle: [{
      name: "Clean Car Tax Credit",
      jurisdiction: "New Mexico Incentive",
      amount: "Up to $3,000 income tax credit",
      used: true,
      validFrom: "2024-05-15",
      validTo: "2029-12-31",
      desc: "Refundable, transferable state income tax credit for buying or leasing (36+ months) a new or used EV, plug-in hybrid or fuel cell vehicle from a licensed dealer. In 2026 it pays $3,000 new EV, $2,500 new PHEV/FCEV, $2,500 used EV and $2,000 used PHEV/FCEV, stepping down each year through 2029. New MSRP must be $55,000 or less; used value $25,000 or less. Get an EMNRD certificate of eligibility within one year, then claim on the NM return.",
      link: "https://clean.energy.nm.gov/?p=1835",
    }],
    charging: [{
      name: "Clean Car Charging Unit Tax Credit",
      jurisdiction: "New Mexico Incentive",
      amount: "Up to $400 tax credit",
      validFrom: "2024-05-15",
      validTo: "2029-12-31",
      desc: "Refundable state income tax credit for the cost of a Level 1 or Level 2 home EV charger, up to $400. The charger must be bought and installed in New Mexico, and you apply to EMNRD for a certificate within one year.",
      link: "https://clean.energy.nm.gov/programs/clean-car-charging-unit-state-tax-credit/",
    }],
  },
  RI: {
    vehicle: [{
      name: "DRIVE EV",
      jurisdiction: "Rhode Island Incentive",
      amount: "$1,750 – $4,500",
      income: true,
      used: true,
      desc: "Rebate for Rhode Island residents who buy or lease from a licensed Rhode Island dealer: $3,000 for a new battery electric or fuel cell vehicle, $2,000 for a new plug-in hybrid, $2,500 for a used BEV or FCEV and $1,750 for a used plug-in hybrid. Income-qualified applicants add DRIVE+ (up to $1,500), for up to $4,500 on a new BEV. Vehicle price caps apply, funds are first come, first served, and you must submit documents within 120 days of purchase.",
      link: "https://drive.ri.gov/drive-ev-project/drive-ev",
    }],
  },
  DC: {
    charging: [{
      name: "Alternative Fuel Infrastructure Credit",
      jurisdiction: "District of Columbia Incentive",
      amount: "Up to $1,000",
      validTo: "2036-12-31",
      desc: "Individual income tax credit for 50% of allowable equipment and installation costs for an EV charging station at a private residence, capped at $1,000 per station. Claimed on the DC individual income tax return; unused credit carries forward two years.",
      link: "https://doee.dc.gov/node/1481281",
    }],
    perks: [
      {
        name: "Reduced EV Registration Fee",
        jurisdiction: "District of Columbia Incentive",
        amount: "$40 initial 2-year registration",
        desc: "New battery electric vehicles under 5,000 lbs pay a reduced $40 fee for the initial two-year DC DMV registration. After two years the standard weight-class fee applies.",
        link: "https://doee.dc.gov/node/1481281",
      },
      {
        name: "Reduced EV Vehicle Excise Tax Rate",
        jurisdiction: "District of Columbia Incentive",
        amount: "1% – 3% excise tax (reduced)",
        validFrom: "2025-02-17",
        desc: "Electric vehicles pay a reduced DC excise tax of 1% (under 3,500 lbs), 2% (3,500 to 4,999 lbs) or 3% (5,000 lbs or more) of fair market value. EVs were fully exempt before February 17, 2025. The reduced rate applies only to newly registered vehicles, not leases.",
        link: "https://dmv.dc.gov/book/dmv-fees/vehicle-title-and-excise-tax-fees",
      },
    ],
  },
};

// 3-digit ZIP prefix ranges → USPS state. Covers the 50 states + DC.
const ZIP_RANGES: [number, number, string][] = [
  [5, 5, "NY"], [10, 27, "MA"], [28, 29, "RI"], [30, 38, "NH"], [39, 49, "ME"],
  [50, 59, "VT"], [60, 69, "CT"], [70, 89, "NJ"], [100, 149, "NY"], [150, 196, "PA"],
  [197, 199, "DE"], [200, 205, "DC"], [206, 219, "MD"], [220, 246, "VA"], [247, 269, "WV"],
  [270, 289, "NC"], [290, 299, "SC"], [300, 319, "GA"], [320, 349, "FL"], [350, 369, "AL"],
  [370, 385, "TN"], [386, 397, "MS"], [398, 399, "GA"], [400, 427, "KY"], [430, 459, "OH"],
  [460, 479, "IN"], [480, 499, "MI"], [500, 528, "IA"], [530, 549, "WI"], [550, 567, "MN"],
  [570, 577, "SD"], [580, 588, "ND"], [590, 599, "MT"], [600, 629, "IL"], [630, 658, "MO"],
  [660, 679, "KS"], [680, 693, "NE"], [700, 714, "LA"], [716, 729, "AR"], [730, 749, "OK"],
  [750, 799, "TX"], [800, 816, "CO"], [820, 831, "WY"], [832, 838, "ID"], [840, 847, "UT"],
  [850, 865, "AZ"], [870, 884, "NM"], [889, 898, "NV"], [900, 961, "CA"], [967, 968, "HI"],
  [970, 979, "OR"], [980, 994, "WA"], [995, 999, "AK"],
];

export const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada",
  NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
  TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

export const stateFromZip = (zip: string): string | null => {
  const prefix = parseInt(zip.slice(0, 3), 10);
  if (Number.isNaN(prefix)) return null;
  for (const [lo, hi, st] of ZIP_RANGES) if (prefix >= lo && prefix <= hi) return st;
  return null;
};

/**
 * Drop programmes belonging to a utility that does not serve this ZIP.
 *
 * Only a definite "no" removes anything. A ZIP we cannot place leaves the list
 * exactly as it was, which is how every state outside California still behaves.
 */
export const forTerritory = (items: Incentive[], zip?: string | null): Incentive[] =>
  items.filter((i) => !i.utility || utilityServesZip(i.utility, zip) !== false);

/**
 * The visitor's own utility first, inside each section.
 *
 * A programme run by the utility that bills this address is the one they can
 * apply for this afternoon, so it should not sit below three statewide schemes
 * they have to read first. Everything else keeps the order it had — the sort is
 * stable, so this only lifts the matching programmes rather than reshuffling
 * the list — and a ZIP we cannot place changes nothing.
 */
export const ownUtilityFirst = (items: Incentive[], zip?: string | null): Incentive[] => {
  const own = servingUtilityFor(zip);
  if (!own) return items;
  return [...items].sort((a, b) => Number(b.utility === own) - Number(a.utility === own));
};

// The visitor's own utility first, then state programs, then federal — otherwise
// matching electricforall ordering within a category.
export const incentivesFor = (state: string, key: CatKey, zip?: string | null): Incentive[] =>
  ownUtilityFirst(forTerritory([
    ...(STATE_INCENTIVES[state]?.[key] ?? []),
    ...(FEDERAL[key] ?? []),
  ], zip), zip);

// ── Utility / Private incentives ─────────────────────────────────────────────
// The "Utility/Private Incentives" sector (implementing_sector=U) is no longer
// served by a reachable API — the canonical developer.nrel.gov host is
// decommissioned, and the live api.data.gov mirror carries no sector field.
// So these flagship utility EV programs are curated by state, and we deep-link to
// the live, sector-categorized state incentives page for the complete list.
export const UTILITY_INCENTIVES: Record<string, Incentive[]> = {
  CA: [
    { name: "PG&E Empower EV", jurisdiction: "Pacific Gas & Electric Incentive", utility: "pge", amount: "Up to $2,500", income: true,
      validTo: "2024-12-31",
      desc: "Income-eligible PG&E customers could receive $500 toward a Level 2 charger and up to $2,000 toward a panel upgrade. The program closed on December 31, 2024; PG&E's Residential EV Charging Rebate Plus now covers income-qualified customers.",
      link: "https://www.pge.com/en/clean-energy/electric-vehicles/empower-ev-program.html" },
    { name: "SCE Pre-Owned EV Rebate", jurisdiction: "Southern California Edison Incentive", utility: "sce", amount: "$1,000 – $4,000", used: true, usedOnly: true, income: true,
      desc: "Rebate for buying or leasing a used EV — $1,000 for most customers, up to $4,000 for income-qualified households in SCE territory.",
      link: "https://www.sce.com/rebates-and-savings/electric-vehicles" },
    { name: "SDG&E EV-TOU Charging Rates", jurisdiction: "San Diego Gas & Electric Incentive", utility: "sdge",
      desc: "Special time-of-use rate plans that lower the cost of charging your EV overnight, plus 'Power Your Drive' make-ready support for home and multifamily charging.",
      link: "https://www.sdge.com/residential/electric-vehicles" },
  ],
  NY: [
    { name: "Con Edison SmartCharge New York", jurisdiction: "Con Edison Incentive", amount: "Avg ~$400/yr",
      desc: "Earn rewards for charging your EV during off-peak hours and on summer event days in Con Edison territory — enrolled automatically via a connected charger or telematics.",
      link: "https://www.coned.com/smartcharge" },
    { name: "PSEG Long Island EV Make-Ready & Rewards", jurisdiction: "PSEG Long Island Incentive",
      desc: "Off-peak charging rewards and make-ready support to reduce the cost of installing home and workplace Level 2 charging on Long Island.",
      link: "https://www.psegliny.com/saveenergyandmoney/electricvehicles" },
  ],
  TX: [
    { name: "Austin Energy Home Charging Rebate", jurisdiction: "Austin Energy Incentive", amount: "Up to $500",
      desc: "Rebate of up to $500 (or 50% of the cost) toward a qualifying Level 2 home charger. Funding is limited and first come, first served.",
      link: "https://austinenergy.com/green-power/plug-in-austin/home-charging" },
    { name: "CPS Energy EV Charging Rebate", jurisdiction: "CPS Energy (San Antonio) Incentive", amount: "Up to $250",
      desc: "Rebate for San Antonio customers who install a qualifying smart Level 2 charger and enroll in managed off-peak charging.",
      link: "https://www.cpsenergy.com/en/residential/savenow/electric-vehicles.html" },
  ],
  CO: [
    { name: "Xcel Energy Income-Qualified EV Rebate", jurisdiction: "Xcel Energy Incentive", amount: "Up to $5,500", income: true, used: true,
      desc: "Up to $5,500 for income-qualified Colorado customers buying a new or used EV (up to $3,000 standard), stackable with state and federal benefits.",
      link: "https://co.my.xcelenergy.com/s/residential/ev" },
    { name: "Xcel Energy EV Accelerate At Home", jurisdiction: "Xcel Energy Incentive",
      desc: "Managed Level 2 home charging for a low monthly fee — Xcel installs and maintains the charger and optimizes charging to off-peak hours.",
      link: "https://co.my.xcelenergy.com/s/residential/ev" },
  ],
  FL: [
    { name: "Duke Energy Off-Peak EV Charging Credit", jurisdiction: "Duke Energy Florida Incentive",
      desc: "Bill credits for charging your EV during off-peak hours through Duke Energy Florida's residential EV charging program.",
      link: "https://www.duke-energy.com/home/products/electric-vehicles" },
    { name: "OUC EV Purchase or Lease Rebate", jurisdiction: "Orlando Utilities Commission Incentive", amount: "$200",
      desc: "A $200 bill credit for OUC residential customers who bought or leased an EV in the last six months. OUC does not offer a separate home charger rebate.",
      link: "https://www.ouc.com/solutions-programs/savings/rebates/electric-vehicle-purchase-lease" },
  ],
  NJ: [
    { name: "PSE&G Residential EV Charging Program", jurisdiction: "PSE&G Incentive", amount: "Up to $1,500",
      desc: "Up to $1,500 toward a smart Level 2 charger and wiring, plus off-peak charging credits for New Jersey PSE&G customers.",
      link: "https://nj.pseg.com/saveenergyandmoney/electricvehicles" },
  ],
  MA: [
    { name: "Eversource & National Grid ConnectedSolutions EV", jurisdiction: "Massachusetts Utility Incentive",
      desc: "Make-ready support and off-peak charging rewards for residential and multifamily Level 2 charging across Eversource and National Grid territory.",
      link: "https://www.eversource.com/content/residential/save-money-energy/explore-alternatives/electric-vehicles" },
  ],
  WA: [
    { name: "Puget Sound Energy / Seattle City Light Charger Rebate", jurisdiction: "Washington Utility Incentive", amount: "Up to $600", income: true,
      desc: "Puget Sound Energy pays up to $300 toward a qualifying Level 2 home charger, or up to $600 plus up to $2,000 toward installation for income-qualified customers. Apply within 60 days of installation. Seattle City Light customers should check its own charger rebate.",
      link: "https://www.pse.com/en/rebates/ev-home-charger" },
  ],
  MI: [
    { name: "DTE Charging Forward", jurisdiction: "DTE Energy Incentive", amount: "$500",
      desc: "$500 rebate for a qualifying Level 2 home charger plus a discounted off-peak EV charging rate for DTE customers.",
      link: "https://www.dteenergy.com/us/en/residential/service-request/electric-vehicles.html" },
    { name: "Consumers Energy PowerMIDrive", jurisdiction: "Consumers Energy Incentive", amount: "$500",
      desc: "Up to $500 rebate for a Level 2 home charger and access to off-peak EV charging rates for Consumers Energy customers.",
      link: "https://www.consumersenergy.com/residential/programs-and-services/electric-vehicles" },
  ],
  IL: [
    { name: "ComEd Residential EV Charging Rebate", jurisdiction: "ComEd Incentive",
      desc: "Charging credits and make-ready support for northern Illinois ComEd customers who charge during off-peak hours.",
      link: "https://www.comed.com/ways-to-save/for-your-home/electric-vehicles" },
  ],
  GA: [
    { name: "Georgia Power Plug-In EV Rate", jurisdiction: "Georgia Power Incentive",
      desc: "A nights-and-weekends time-of-use rate that sharply lowers the cost of charging your EV at home during off-peak hours.",
      link: "https://www.georgiapower.com/residential/save-money-and-energy/products-programs/electric-vehicles.html" },
    { name: "Multifamily Property Charging", jurisdiction: "Georgia Power Incentive", amount: "Up to $50,000",
      audience: "business",
      desc: "Multifamily property owners and developers can earn up to $50,000 per project — and up to $150,000 per year — toward EV charging installations for their communities.",
      link: "https://www.georgiapower.com/business/products-programs.html" },
    { name: "Make Ready Infrastructure Program", jurisdiction: "Georgia Power Incentive", amount: "Up to $300,000 per project",
      audience: "business",
      validTo: "2028-12-31",
      desc: "Georgia Power helps businesses and fleet operators fund the electrical infrastructure — wiring, conduit, panels, and service upgrades — required to support new EV charging stations of six or more ports or one DC fast charger. Runs through December 31, 2028, or until funding is used up.",
      link: "https://www.georgiapower.com/business/products-programs/business-solutions/electric-transportation-business-programs/make-ready.html" },
  ],
  MD: [
    { name: "BGE / Pepco / Delmarva EVsmart", jurisdiction: "Maryland Utility Incentive", amount: "Up to $300",
      desc: "Up to $300 rebate toward a smart Level 2 home charger plus off-peak charging rewards across Maryland's major utilities.",
      link: "https://www.bge.com/SmartEnergy/InnovationTechnology/Pages/ElectricVehicles.aspx" },
  ],
  OR: [
    { name: "Portland General Electric Smart Charging", jurisdiction: "PGE Incentive", amount: "Up to $300 ($1,000 income-eligible)", income: true,
      desc: "Rebate toward a smart Level 2 charger and enrollment rewards for managed off-peak charging for PGE customers.",
      link: "https://portlandgeneral.com/energy-choices/electric-vehicles-charging/charging-your-ev/charging-your-ev-at-home" },
  ],
  CT: [
    { name: "Eversource & UI EV Charging Rewards", jurisdiction: "Connecticut Utility Incentive", amount: "Up to $300/yr",
      statusNote: "Charger rebates now income-qualified only",
      desc: "Managed-charging rewards of up to $300 a year for charging off-peak through Connecticut's utilities. Since January 1, 2026, charger and wiring rebates are limited to income-qualified residents.",
      link: "https://www.eversource.com/residential/save-money-energy/clean-energy-options/electric-vehicles/charging-stations/connecticut-ev-program-changes" },
  ],
  MN: [
    { name: "Xcel Energy Optimize Your Charge", jurisdiction: "Xcel Energy Incentive",
      desc: "Bill credits for charging your EV during off-peak hours, plus EV charger rebates for participating Minnesota Xcel Energy customers.",
      link: "https://mn.my.xcelenergy.com/s/residential/ev" },
  ],
};

/** Curated flagship utility EV programs for a state (empty when none are curated),
 *  narrowed to the utilities that actually serve the ZIP when we know it. */
export const utilityIncentivesFor = (state: string, zip?: string | null): Incentive[] =>
  ownUtilityFirst(forTerritory(UTILITY_INCENTIVES[state] ?? [], zip), zip);

/** Deep-link to the live, sector-categorized incentives page for a state. */
export const utilityProgramsUrl = (state: string): string =>
  `https://afdc.energy.gov/laws/state?state=${encodeURIComponent(state)}`;

const ALL_CATS: CatKey[] = ["vehicle", "charging", "electricity", "perks"];

/**
 * Everything a private buyer at this ZIP could claim, in the order that matters
 * on a car: what comes off the purchase first, then what makes it cheaper to
 * run.
 *
 * Written for the marketplace listing page, which used to offer only a link to
 * go and look the programmes up. It already knows the state and the ZIP, and a
 * used 2012 LEAF cannot claim a new-car rebate, so it can say which ones apply
 * rather than asking the visitor to find out.
 *
 * Business-only programmes are dropped — Georgia's biggest is a $30,000 cap on
 * commercial charger construction — as are programmes whose published window
 * has closed. Names are deduped: the same utility programme is curated in both
 * a category and the utility list.
 */
export function consumerIncentivesFor(
  state: string,
  zip?: string | null,
  options: { usedCar?: boolean; today?: string } = {},
): Incentive[] {
  const { usedCar = false, today = todayIso() } = options;
  const claimable = (i: Incentive) =>
    (i.audience ?? "consumer") === "consumer" && incentiveWindow(i, today).state === "open";

  const all = [
    // A used car cannot claim a rebate written for a new one. Everything outside
    // the vehicle category is about charging or running it, and applies either way.
    ...incentivesFor(state, "vehicle", zip).filter((i) => !usedCar || i.used),
    ...ALL_CATS.filter((k) => k !== "vehicle").flatMap((k) => incentivesFor(state, k, zip)),
    ...utilityIncentivesFor(state, zip),
  ]
    .filter(claimable)
    // And the mirror of it: LADWP's Used EV Rebate, PG&E's and SCE's pre-owned
    // programmes pay for a second-hand car only, wherever they are curated.
    .filter((i) => usedCar || !i.usedOnly);

  const seen = new Set<string>();
  return all.filter((i) => (seen.has(i.name) ? false : (seen.add(i.name), true)));
}

/** Largest dollar figure referenced in an amount string (e.g. "$1,350 - $2,000" → 2000). */
const maxDollars = (s?: string): number => {
  if (!s) return 0;
  const matches = [...s.matchAll(/\$\s?([\d,]+)/g)].map((m) => parseInt(m[1].replace(/,/g, ""), 10));
  return matches.length ? Math.max(...matches) : 0;
};

export interface IncentiveHeadline {
  state: string;
  stateName: string;
  count: number;
  topAmount: number | null;
  items: { name: string; amount?: string }[];
  /**
   * Whether any programme in this state actually reduces the price of the car.
   * Georgia's curated set, for instance, is entirely chargers and rate plans:
   * a panel that says "up to $X" beside a vehicle comparison without saying so
   * implies purchase help that does not exist here.
   */
  hasVehicleProgram: boolean;
  /** Largest award among programmes that do reduce the vehicle price. */
  topVehicleAmount: number | null;
}

export interface IncentiveHeadlineOptions {
  /**
   * Restrict to what this audience can claim. "consumer" drops the commercial
   * and multifamily construction programmes, which are the largest numbers in
   * several states and therefore the ones that were winning the headline.
   */
  audience?: "consumer" | "business";
  /**
   * The reader's local calendar date, for the open/ended check. Injected rather
   * than read from the clock so the behaviour is testable without freezing time
   * — same contract as lib/incentive-window.
   */
  today?: string;
}

/**
 * Compact summary of the incentives available in a state (state + federal),
 * for the calculator's "typical incentives" panel. Dedupes by name, ranks by
 * dollar amount, and returns the headline figure + top few programs.
 */
export function incentiveHeadline(
  state: string,
  options: IncentiveHeadlineOptions = {},
): IncentiveHeadline {
  const { audience, today = todayIso() } = options;
  /* The Rebates page runs every programme through incentiveWindow() and marks
     the closed ones. This panel did not, so a CMS-authored end date took a
     programme off one surface and left it on the other — and since the panel
     ranks by dollar value, an expired programme could still be the headline.
     A blank window still means "no claim either way", which reads as open. */
  const claimable = (i: Incentive) =>
    (!audience || (i.audience ?? "consumer") === audience) &&
    incentiveWindow(i, today).state === "open";

  // vehicle-category programmes are tracked separately, because "up to $X" means
  // something entirely different depending on whether X comes off the car
  const vehicleNames = new Set(
    incentivesFor(state, "vehicle").filter(claimable).map((i) => i.name),
  );
  const all = ALL_CATS.flatMap((k) => incentivesFor(state, k)).filter(claimable);
  const seen = new Set<string>();
  const unique = all.filter((i) => (seen.has(i.name) ? false : (seen.add(i.name), true)));
  const ranked = [...unique].sort((a, b) => maxDollars(b.amount) - maxDollars(a.amount));
  const top = maxDollars(ranked[0]?.amount);
  const topVehicle = Math.max(
    0,
    ...unique.filter((i) => vehicleNames.has(i.name)).map((i) => maxDollars(i.amount)),
  );
  return {
    state,
    stateName: STATE_NAMES[state] ?? state,
    count: unique.length,
    topAmount: top || null,
    items: ranked.slice(0, 6).map((i) => ({ name: i.name, amount: i.amount })),
    hasVehicleProgram: vehicleNames.size > 0,
    topVehicleAmount: topVehicle || null,
  };
}

// ── CMS overlay ──────────────────────────────────────────────────────────────
// A DB-backed incentive keyed into one of the three buckets. `scope` chooses the
// bucket: federal → FEDERAL[category], state → STATE_INCENTIVES[state][category],
// utility → UTILITY_INCENTIVES[state].
export interface IncentiveOverride {
  scope: "federal" | "state" | "utility";
  state?: string | null;
  category?: CatKey | null;
  hidden?: boolean;
  incentive: Incentive;
}

// Resolve (creating as needed) the target array for a row, or null if the row
// is missing the fields its scope requires.
function bucketFor(row: IncentiveOverride): Incentive[] | null {
  if (row.scope === "federal") {
    const k = row.category;
    if (!k) return null;
    return (FEDERAL[k] ?? (FEDERAL[k] = []));
  }
  if (row.scope === "state") {
    const st = row.state, k = row.category;
    if (!st || !k) return null;
    const s = STATE_INCENTIVES[st] ?? (STATE_INCENTIVES[st] = {});
    return s[k] ?? (s[k] = []);
  }
  // utility
  const st = row.state;
  if (!st) return null;
  return UTILITY_INCENTIVES[st] ?? (UTILITY_INCENTIVES[st] = []);
}

// Apply DB incentive overrides onto the curated sets IN PLACE. Called once at
// boot (src/lib/content-hydrate.ts) before the app renders. Within a bucket a
// row overrides a same-name static entry (or is appended); a hidden row removes
// the same-name static entry. Dedupes by name within its bucket.
export function applyIncentiveOverrides(rows: IncentiveOverride[]): void {
  // Removals first so a hidden row can't be re-added by an add row in the same pass.
  for (const row of rows) {
    if (!row.hidden) continue;
    const bucket = bucketFor(row);
    if (!bucket) continue;
    const idx = bucket.findIndex((i) => i.name === row.incentive.name);
    if (idx >= 0) bucket.splice(idx, 1);
  }
  for (const row of rows) {
    if (row.hidden) continue;
    const bucket = bucketFor(row);
    if (!bucket) continue;
    const idx = bucket.findIndex((i) => i.name === row.incentive.name);
    if (idx >= 0) bucket[idx] = row.incentive;
    else bucket.push(row.incentive);
  }
}
