// Placeholder legal copy. It describes what the code actually does, but it is
// NOT legal advice: replace it with counsel-reviewed text before launch.

export interface LegalDoc {
	title: string;
	sections: { heading: string; body: string[] }[];
}

const PLACEHOLDER =
	'Placeholder text. Replace with counsel-reviewed wording, including the operator’s legal name, address and contact details, before launch.';

export const LEGAL_DOCS: Record<'terms' | 'privacy' | 'age', LegalDoc> = {
	terms: {
		title: 'Terms of use',
		sections: [
			{ heading: 'About these terms', body: [PLACEHOLDER] },
			{
				heading: 'Who can use the service',
				body: [
					'You must be an adult (18 or over, or the age of majority where you live, if higher) and legally allowed to use this kind of service where you are.',
					'The service is not available in some regions.'
				]
			},
			{
				heading: 'AI characters',
				body: [
					'The characters you can chat with are software, not people, and the chat says so. What they write is fiction and can be wrong. Don’t rely on it for advice.',
					'Every character is an adult. Sexual content involving anyone under 18, real people without their consent, or real harm is not allowed. Messages are checked automatically, and chat closes for the day after repeated attempts.',
					'If you write about suicide or hurting yourself, the character stops and we show you where to reach a person: findahelpline.com lists free, confidential lines by country. In immediate danger, call your local emergency number.'
				]
			},
			{
				heading: 'Plans and cancellation',
				body: [
					'A group pass is one payment for a fixed time and doesn’t renew.',
					'Subscriptions renew automatically until you cancel. You can cancel in one click from your account; access continues until the end of the period you paid for.',
					'Payments are processed by our payment processor on its own secure page.'
				]
			}
		]
	},
	privacy: {
		title: 'Privacy',
		sections: [
			{ heading: 'About this notice', body: [PLACEHOLDER] },
			{
				heading: 'What we keep',
				body: [
					'A random account number, and a scrambled copy of your access code, so your plan and progress stay yours. You don’t need to give an email address. If you choose to sign in with one, we keep it.',
					'That you confirmed you are an adult, and when. Where the law requires a check by an outside provider, also the provider’s reference number. We never receive or store identity documents or photos.',
					'Your plan and the payment events our processor sends us. We never see or store card details.',
					'A sign-in session (a random token, stored only as a hash).',
					'How far you got in each session, the choices that led there and the endings you have found, so you can pick up where you left off.',
					'Your chats with AI characters, encrypted, up to the latest 200 messages for each. You can delete a chat at any time. We also count your messages per day.',
					'Your votes in group rooms, for one day.'
				]
			},
			{
				heading: 'AI chat',
				body: [
					'To write a reply, we send the recent conversation to the company that runs the AI model for us. We never send your account number or anything else that says who you are, so please don’t write it in the chat.'
				]
			},
			{
				heading: 'What we look up but don’t keep',
				body: [
					'Your approximate country, from your IP address, to apply regional restrictions. IP geolocation by DB-IP (db-ip.com), licensed under CC BY 4.0.'
				]
			},
			{
				heading: 'Analytics',
				body: [
					'Self-hosted, cookieless and aggregate only. No third-party trackers or advertising pixels.'
				]
			},
			{
				heading: 'Backups',
				body: ['Encrypted before they leave the server.']
			}
		]
	},
	age: {
		title: '18+ policy',
		sections: [
			{ heading: 'About this policy', body: [PLACEHOLDER] },
			{
				heading: 'Adults only',
				body: [
					'All session content is for adults. Nothing beyond the public pages is shown until you have confirmed that you are 18 or older.',
					'In countries whose law requires it, an independent provider checks your age instead. We keep only the outcome, never your documents.'
				]
			}
		]
	}
};
