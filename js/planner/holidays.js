// Carried over from the Beaverks year planner.
/** Philippine holidays, by year. Read-only in the app: they change only by editing this file.
 * To add a year, copy a block and fill in its proclamation. To add an Eid date once it is proclaimed, add a line to `list` and take its name out of `awaited`.
 * Never work a date out or guess it. A year that isn't here shows no holidays. */

export const HOLIDAY_KIND = { regular: 'Regular holiday', special: 'Special non-working day', working: 'Special working day' };
export const HOLIDAYS = {
  2027: {
    source: 'Proclamation No. 1427', awaited: ['Eidul Fitr', 'Eidul Adha'],
    list: [
      { day: '2027-01-01', name: "New Year's Day", kind: 'regular' },
      { day: '2027-02-06', name: 'Chinese New Year', kind: 'special' },
      { day: '2027-02-25', name: 'EDSA Anniversary', kind: 'working' },
      { day: '2027-03-25', name: 'Maundy Thursday', kind: 'regular' },
      { day: '2027-03-26', name: 'Good Friday', kind: 'regular' },
      { day: '2027-03-27', name: 'Black Saturday', kind: 'special' },
      { day: '2027-04-09', name: 'Araw ng Kagitingan', kind: 'regular' },
      { day: '2027-05-01', name: 'Labor Day', kind: 'regular' },
      { day: '2027-06-12', name: 'Independence Day', kind: 'regular' },
      { day: '2027-08-21', name: 'Ninoy Aquino Day', kind: 'special' },
      { day: '2027-08-30', name: 'National Heroes Day', kind: 'regular' },
      { day: '2027-11-01', name: "All Saints' Day", kind: 'special' },
      { day: '2027-11-02', name: "All Souls' Day", kind: 'special' },
      { day: '2027-11-30', name: 'Bonifacio Day', kind: 'regular' },
      { day: '2027-12-08', name: 'Immaculate Conception', kind: 'special' },
      { day: '2027-12-24', name: 'Christmas Eve', kind: 'special' },
      { day: '2027-12-25', name: 'Christmas Day', kind: 'regular' },
      { day: '2027-12-30', name: 'Rizal Day', kind: 'regular' },
      { day: '2027-12-31', name: 'Last Day of the Year', kind: 'special' },
    ],
  },
};
