import type { LibraryTags } from './tags'

/**
 * Ready-made WhatsApp message templates, written to pass Meta review:
 * a clear purpose, variables in order ({{1}}, {{2}} ...), never two
 * variables side by side, never a variable at the very start or end,
 * and sample values for every variable.
 *
 * Picking one fills the normal "New template" form; nothing is sent to
 * Meta until the person submits it there, so they can adjust wording,
 * language and buttons first.
 */
export interface LibraryTemplateButton {
  type: 'QUICK_REPLY'
  text: string
}

export interface LibraryMessageTemplate extends LibraryTags {
  /** Meta template name: lower case, digits and underscores. */
  name: string
  category: 'Marketing' | 'Utility'
  /** Short English title shown in the picker. */
  title: string
  body: string
  /** One sample per {{n}}, in order. */
  samples: string[]
  footer?: string
  buttons?: LibraryTemplateButton[]
}

export const LIBRARY_MESSAGE_TEMPLATES: readonly LibraryMessageTemplate[] = [
  // ---------------------------------------------------------------- general
  {
    name: 'welcome_new_customer',
    title: 'Welcome a new customer',
    category: 'Marketing',
    industries: ['general'],
    uses: ['welcome'],
    body: 'Hi {{1}}, welcome to {{2}}! Save this number to reach us any time. Reply here with a question and our team will answer shortly.',
    samples: ['Priya', 'Riverside Store'],
    footer: 'Reply STOP to opt out',
  },
  {
    name: 'order_confirmation',
    title: 'Confirm an order',
    category: 'Utility',
    industries: ['general'],
    uses: ['sales'],
    body: 'Hi {{1}}, thank you for your order {{2}}. The total is {{3}}. We will message you here as soon as it is on its way.',
    samples: ['Priya', '#10482', 'INR 2,450'],
  },
  {
    name: 'appointment_reminder',
    title: 'Remind about an appointment',
    category: 'Utility',
    industries: ['general'],
    uses: ['booking'],
    body: 'Hi {{1}}, this is a reminder of your appointment on {{2}} at {{3}}. Please confirm below, or let us know if you need another time.',
    samples: ['Priya', '12 December', '4:30 pm'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Confirm' },
      { type: 'QUICK_REPLY', text: 'Change time' },
    ],
  },
  {
    name: 'payment_reminder',
    title: 'Remind about a payment',
    category: 'Utility',
    industries: ['general'],
    uses: ['sales'],
    body: 'Hi {{1}}, a friendly reminder that invoice {{2}} for {{3}} is due on {{4}}. Reply here if you have any questions.',
    samples: ['Priya', 'INV-2207', 'INR 8,000', '15 December'],
  },
  {
    name: 'support_follow_up',
    title: 'Follow up on a support request',
    category: 'Utility',
    industries: ['general'],
    uses: ['support'],
    body: 'Hi {{1}}, we are following up on your request {{2}}. Is everything working as expected now?',
    samples: ['Priya', '#5531'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Yes, all good' },
      { type: 'QUICK_REPLY', text: 'I still need help' },
    ],
  },
  {
    name: 'feedback_request',
    title: 'Ask for feedback',
    category: 'Marketing',
    industries: ['general'],
    uses: ['feedback'],
    body: 'Hi {{1}}, thank you for choosing {{2}}. How was your experience? Your feedback helps us get better.',
    samples: ['Priya', 'Riverside Store'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Great' },
      { type: 'QUICK_REPLY', text: 'Good' },
      { type: 'QUICK_REPLY', text: 'Could be better' },
    ],
  },
  {
    name: 'special_offer',
    title: 'Share a special offer',
    category: 'Marketing',
    industries: ['general'],
    uses: ['marketing'],
    body: 'Hi {{1}}, enjoy {{2}} off your next visit to {{3}} until {{4}}. Reply YES and we will hold the offer for you.',
    samples: ['Priya', '15%', 'Riverside Store', '31 December'],
    footer: 'Reply STOP to opt out',
  },

  {
    name: 'booking_confirmation',
    title: 'Confirm a booking',
    category: 'Utility',
    industries: ['general'],
    uses: ['booking'],
    body: 'Hi {{1}}, your booking with {{2}} is confirmed for {{3}}. Your reference is {{4}}. Reply here if you need to change anything.',
    samples: ['Priya', 'Riverside Studio', '12 December at 4:30 pm', 'BK-3391'],
  },
  {
    name: 'order_shipped',
    title: 'Order on its way',
    category: 'Utility',
    industries: ['general'],
    uses: ['sales'],
    body: 'Hi {{1}}, your order {{2}} is on its way and should reach you by {{3}}. Reply here if you have any questions about the delivery.',
    samples: ['Priya', '#10482', 'Friday 13 December'],
  },
  {
    name: 'payment_received',
    title: 'Confirm a payment',
    category: 'Utility',
    industries: ['general'],
    uses: ['sales'],
    body: 'Hi {{1}}, we have received your payment of {{2}} for {{3}}. Thank you. Keep this message as your receipt, reference {{4}}, for your records.',
    samples: ['Priya', 'INR 8,000', 'invoice INV-2207', 'PAY-77120'],
  },
  {
    name: 'missed_enquiry',
    title: 'Reply to a missed enquiry',
    category: 'Utility',
    industries: ['general'],
    uses: ['support'],
    body: 'Hi {{1}}, thank you for contacting {{2}}. Sorry we could not reply sooner. Tell us how we can help and a member of our team will answer right away.',
    samples: ['Priya', 'Riverside Store'],
  },
  {
    name: 'updates_opt_in_confirmed',
    title: 'Confirm WhatsApp updates sign-up',
    category: 'Utility',
    industries: ['general'],
    uses: ['welcome'],
    body: 'Hi {{1}}, you are now signed up for WhatsApp updates from {{2}}. You can reply STOP at any time to stop receiving them.',
    samples: ['Priya', 'Riverside Store'],
  },
  {
    name: 'we_miss_you',
    title: 'Win back a past customer',
    category: 'Marketing',
    industries: ['general'],
    uses: ['marketing'],
    body: 'Hi {{1}}, it has been a while since we last saw you at {{2}}. Here is {{3}} off your next visit, valid until {{4}}. Reply YES and we will save it for you.',
    samples: ['Priya', 'Riverside Store', '10%', '31 January'],
    footer: 'Reply STOP to opt out',
  },

  // ------------------------------------------------------------- restaurant
  {
    name: 'table_booking_confirmed',
    title: 'Confirm a table booking',
    category: 'Utility',
    industries: ['restaurant'],
    uses: ['reservation'],
    body: 'Hi {{1}}, your table for {{2}} at {{3}} is booked for {{4}} at {{5}}. Reply here if your plans change.',
    samples: ['Arjun', '4', 'Spice Garden', 'Friday 13 December', '8:00 pm'],
  },
  {
    name: 'table_booking_reminder',
    title: 'Remind about a table booking',
    category: 'Utility',
    industries: ['restaurant'],
    uses: ['reservation'],
    body: 'Hi {{1}}, we look forward to seeing you today at {{2}} for your table for {{3}}. Will you still be joining us?',
    samples: ['Arjun', '8:00 pm', '4'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Yes, see you' },
      { type: 'QUICK_REPLY', text: 'Running late' },
      { type: 'QUICK_REPLY', text: 'Cancel booking' },
    ],
  },
  {
    name: 'order_ready_pickup',
    title: 'Order ready for pickup',
    category: 'Utility',
    industries: ['restaurant'],
    uses: ['sales'],
    body: 'Hi {{1}}, your order {{2}} is ready for pickup at {{3}}. Show this message at the counter.',
    samples: ['Arjun', '#A17', 'Spice Garden, MG Road'],
  },
  {
    name: 'delivery_on_the_way',
    title: 'Delivery on the way',
    category: 'Utility',
    industries: ['restaurant'],
    uses: ['sales'],
    body: 'Hi {{1}}, your order {{2}} has left our kitchen and should reach you in about {{3}} minutes.',
    samples: ['Arjun', '#A17', '25'],
  },
  {
    name: 'restaurant_feedback',
    title: 'Ask how the meal was',
    category: 'Marketing',
    industries: ['restaurant'],
    uses: ['feedback'],
    body: 'Hi {{1}}, thank you for dining at {{2}}. How was your meal today?',
    samples: ['Arjun', 'Spice Garden'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Loved it' },
      { type: 'QUICK_REPLY', text: 'It was fine' },
      { type: 'QUICK_REPLY', text: 'Not great' },
    ],
  },
  {
    name: 'weekend_menu_offer',
    title: 'Promote a weekend menu',
    category: 'Marketing',
    industries: ['restaurant'],
    uses: ['marketing'],
    body: 'Hi {{1}}, this weekend at {{2}} we are serving {{3}}. Reply BOOK and we will save you a table.',
    samples: ['Arjun', 'Spice Garden', 'a coastal seafood menu'],
    footer: 'Reply STOP to opt out',
  },

  // ------------------------------------------------------------------ hotel
  {
    name: 'hotel_booking_confirmation',
    title: 'Confirm a room booking',
    category: 'Utility',
    industries: ['hotel'],
    uses: ['booking'],
    body: 'Dear {{1}}, your stay at {{2}} is confirmed. Check-in {{3}}, check-out {{4}}. Your confirmation number is {{5}}. Reply here with any questions.',
    samples: ['Ms Sharma', 'The Riverside Hotel', '20 December', '23 December', 'RH48213'],
  },
  {
    name: 'room_rate_quote',
    title: 'Send a room rate quote',
    category: 'Utility',
    industries: ['hotel'],
    uses: ['sales'],
    body: 'Dear {{1}}, for {{2}} to {{3}} for {{4}} guests, our best available rate is {{5}} per night, including breakfast. Shall we reserve it for you?',
    samples: ['Ms Sharma', '20 December', '23 December', '2', 'INR 7,800'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Book this' },
      { type: 'QUICK_REPLY', text: 'Talk to us' },
    ],
  },
  {
    name: 'pre_arrival_confirmation',
    title: 'Confirm arrival a day before',
    category: 'Utility',
    industries: ['hotel'],
    uses: ['reservation'],
    body: 'Dear {{1}}, we look forward to welcoming you to {{2}} tomorrow, {{3}}. Please confirm you are still arriving so we can have your room ready.',
    samples: ['Ms Sharma', 'The Riverside Hotel', '20 December'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Yes, arriving' },
      { type: 'QUICK_REPLY', text: 'Change my dates' },
      { type: 'QUICK_REPLY', text: 'Cancel stay' },
    ],
  },
  {
    name: 'arrival_day_welcome',
    title: 'Welcome on arrival day',
    category: 'Utility',
    industries: ['hotel'],
    uses: ['reservation'],
    body: 'Good morning {{1}}, today is the day! Check-in at {{2}} opens at {{3}}. Reply with your arrival time and we will be ready for you.',
    samples: ['Ms Sharma', 'The Riverside Hotel', '2:00 pm'],
  },
  {
    name: 'special_request_capture',
    title: 'Ask for special requests',
    category: 'Utility',
    industries: ['hotel'],
    uses: ['profile', 'reservation'],
    body: 'Dear {{1}}, is there anything we can arrange before your stay on {{2}}? Choose below or reply with your request.',
    samples: ['Ms Sharma', '20 December'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Airport pickup' },
      { type: 'QUICK_REPLY', text: 'Early check-in' },
      { type: 'QUICK_REPLY', text: 'Celebration' },
    ],
  },
  {
    name: 'guest_preferences',
    title: 'Collect guest preferences',
    category: 'Utility',
    industries: ['hotel'],
    uses: ['profile'],
    body: 'Dear {{1}}, to make your stay at {{2}} more comfortable, please reply with your preferred bed type, pillow choice and any dietary needs.',
    samples: ['Ms Sharma', 'The Riverside Hotel'],
  },
  {
    name: 'post_stay_feedback',
    title: 'Ask about the stay',
    category: 'Marketing',
    industries: ['hotel'],
    uses: ['feedback'],
    body: 'Dear {{1}}, thank you for staying with us at {{2}}. How would you rate your stay?',
    samples: ['Ms Sharma', 'The Riverside Hotel'],
    buttons: [
      { type: 'QUICK_REPLY', text: 'Excellent' },
      { type: 'QUICK_REPLY', text: 'Good' },
      { type: 'QUICK_REPLY', text: 'Needs work' },
    ],
  },
  {
    name: 'hotel_seasonal_offer',
    title: 'Share a seasonal stay offer',
    category: 'Marketing',
    industries: ['hotel'],
    uses: ['marketing', 'sales'],
    body: 'Dear {{1}}, stay {{2}} nights at {{3}} before {{4}} and enjoy a complimentary upgrade. Reply BOOK and we will check dates for you.',
    samples: ['Ms Sharma', '3', 'The Riverside Hotel', '31 January'],
    footer: 'Reply STOP to opt out',
  },
]
