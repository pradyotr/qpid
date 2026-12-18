// Only on the website: metro.config.js leaves this screen out of the apps.
//
// Everything here must be true for the code. When you change what the server stores, logs or sends
// to others, change this text and UPDATED in lib/operator.ts too.
import { LegalPage, type Section } from '../components/Legal';
import { CONTACT, HOSTING, OPERATOR } from '../lib/operator';

const sections: Section[] = [
  {
    title: 'The short version',
    body: [[
      'Your letters, notebooks and bottles are locked in your browser. We store them, but we can\'t read them.',
      'Nobody learns that you wrote to them or sent a wish, unless you both did.',
      'There are no ads, no tracking and no analytics, and we don\'t sell anything about you.',
      'You can delete your account in settings. That deletes your data straight away.',
    ]],
  },
  {
    title: 'What we store if you are a guest',
    body: [[
      'A random account number, when it was made, and when you were last here.',
      'Your bottles, locked, with who wrote each page (as an account number), its size and its time.',
    ]],
  },
  {
    title: 'What we store if you make a profile',
    body: [
      'All of the above, and:',
      [
        'Your username, name, short text, picture and who may find you. We make a new copy of your picture, which removes the place and other details that a photo file can hold.',
        'Proof of your password and recovery code, not the password or the code. They never leave your browser.',
        'Your letters and the names you write to, locked. We see how many items there are, how big they are and when they change.',
        'Your wishes: when you sent them and, as a scrambled code, who they are for. Our server uses that code to find out if two people wished for each other. We don\'t look at it for anything else.',
        'Your matches: that two accounts matched, and when.',
        'Who you blocked, also as a scrambled code.',
        'If you verify an email: a scrambled code made from the address, so that it can\'t verify a second profile. We use the address to send one code and then forget it.',
        'Badges that we give by hand: a golden crown, or a captain\'s hat to thank you for a tip. We don\'t store tips. Your payment app and ours keep the payment, with the note you send.',
      ],
    ],
  },
  {
    title: 'When we can read something',
    body: [
      'If someone reports a bottle, their browser gives us a key that opens the pages the two of you wrote to each other in bottles, and nothing else. We use it to decide what to do, and delete the key when the report is closed. If someone reports a profile, we look at the profile.',
      'Your browser gets the program that locks your letters from our server. You trust us to send the right program, as with every website.',
    ],
  },
  {
    title: 'Your network address',
    body: [
      'Every website sees the network (IP) address of its visitors. We don\'t write it down. We keep a scrambled code made from it:',
      [
        'for up to 2 days, to stop people from guessing passwords or making many accounts,',
        'for up to 30 days with your session, so that if we ban someone, new guests can\'t come in from the same connection for a day.',
      ],
    ],
  },
  {
    title: 'What other people see',
    body: [[
      'Your profile and its badges, as far as you choose in settings.',
      'If you wear the crown, the person who finds your bottle can see your photos in it, so they can tell that a crown wrote it. They still don\'t learn who you are.',
      'While you share an open bottle: if you are on qpid right now. The other person never learns who you are.',
      'After a match: that you are thinking of each other, and what you put in the notebook you share.',
      'If you block someone, they are not told. If you share a notebook, they can see that it is closed.',
    ]],
  },
  {
    title: 'Companies that help us',
    body: [
      [
        `Our server is at ${HOSTING}.`,
        'Cloudflare also keeps a copy of our backups. They are locked, and Cloudflare can\'t open them.',
        'Cloudflare Turnstile checks that you are a person when you make an account, or after several wrong passwords. Cloudflare then gets your network address and details about your browser. It also uses them to improve its check. See cloudflare.com/turnstile-privacy-policy.',
        'Resend delivers the email with your code, if you verify an email. It gets your address and the email.',
        `Resend also receives the emails you write to ${CONTACT}.`,
      ],
      'These companies may handle data in other countries. We give data to nobody else, unless a law makes us. Even then we can\'t hand over the content of letters, because we can\'t open them.',
    ],
  },
  {
    title: 'In your browser',
    body: [
      'We set one cookie, which keeps you signed in. Your browser also stores your letters, drafts and keys, so that qpid works. Signing out deletes them. None of this is used to follow you.',
    ],
  },
  {
    title: 'How long we keep things',
    body: [[
      'Your data stays until you delete it or your account.',
      'If you delete your account, everything above is deleted straight away, and shared notebooks and bottles disappear for the other person too. Backups are overwritten within 14 days.',
      'Reports about an account are kept as long as the account exists.',
    ]],
  },
  {
    title: 'Your rights',
    body: [
      'You can see and change your profile, read your letters, and delete your account yourself. You can also ask us what we have about you, ask us to correct or delete it, take back your consent, or complain. Deleting your account takes back your consent.',
      `Write to ${CONTACT}. We answer within 24 hours that we got your message, and solve it within 7 days. If you are not happy with the answer, you can go to the data protection authority of your country, such as the Data Protection Board of India.`,
    ],
  },
  {
    title: 'Age',
    body: ['qpid is for adults. If you are under 18, please don\'t use it. If you think that a child is using qpid, tell us and we will delete the account.'],
  },
  {
    title: 'If something goes wrong',
    body: ['If someone gets data that they shouldn\'t have, we tell you on the website and tell the authorities, as the law asks.'],
  },
  {
    title: 'Who we are',
    body: [`qpid is run by ${OPERATOR}, who is also the person to contact about privacy and complaints: ${CONTACT}. If we change this policy in a way that matters, we tell you on the website before it applies.`],
  },
];

export default function Privacy() {
  return <LegalPage title="privacy policy" intro="qpid holds feelings that people don't show to anyone. This page says what we store, what we can see, and what we can't." sections={sections} />;
}
