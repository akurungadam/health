// Adds a Clinical Questionnaire menu to every form that an Active clinical questionnaire applies to.

frappe.provide("healthcare");

healthcare.ClinicalQuestionnaireLauncher = class ClinicalQuestionnaireLauncher {
	// Fetched once per page load, so forms without clinical questionnaires make no further calls.
	static get_doctypes() {
		ClinicalQuestionnaireLauncher.doctypes ??= frappe.xcall(
			"healthcare.healthcare.doctype.clinical_questionnaire.clinical_questionnaire.get_clinical_questionnaire_doctypes",
			{},
			"GET",
		);
		return ClinicalQuestionnaireLauncher.doctypes;
	}

	static async add_buttons(frm) {
		if (
			frm.is_new() ||
			!(await ClinicalQuestionnaireLauncher.get_doctypes()).includes(frm.doctype)
		)
			return;
		const clinical_questionnaires = await frappe.xcall(
			"healthcare.healthcare.doctype.clinical_questionnaire.clinical_questionnaire.get_clinical_questionnaires_for",
			{ doctype: frm.doctype, name: frm.doc.name },
			"GET",
		);
		clinical_questionnaires.forEach(clinical_questionnaire => {
			frm.add_custom_button(
				frappe.utils.escape_html(clinical_questionnaire),
				() =>
					new ClinicalQuestionnaireLauncher(
						frm,
						clinical_questionnaire,
					).open(),
				__("Clinical Questionnaire"),
			);
		});
	}

	constructor(frm, clinical_questionnaire) {
		this.frm = frm;
		this.clinical_questionnaire = clinical_questionnaire;
	}

	async open() {
		this.dialog = new frappe.ui.Dialog({
			title: frappe.utils.escape_html(this.clinical_questionnaire),
			size: "large",
			static: true,
			fields: [
				{
					fieldtype: "Link",
					fieldname: "patient",
					label: __("Patient"),
					options: "Patient",
					default: this.get_patient(),
					read_only: 1,
				},
				{ fieldtype: "Column Break" },
				{
					fieldtype: "Link",
					fieldname: "company",
					label: __("Company"),
					options: "Company",
					default:
						this.frm.doc.company ||
						frappe.defaults.get_user_default("Company"),
					read_only: this.frm.doc.company ? 1 : 0,
				},
				{ fieldtype: "Section Break" },
				{ fieldtype: "HTML", fieldname: "questions" },
			],
			primary_action_label: __("Submit"),
			primary_action: () => this.submit(),
		});
		// Static stops an outside click or Escape from losing the answers; the cross still closes it.
		this.dialog.get_close_btn().show();
		this.dialog.$wrapper.addClass("clinical-questionnaire-dialog");
		this.$status = $(
			`<span class="clinical-questionnaire-status"></span>`,
		).prependTo(this.dialog.$wrapper.find(".modal-footer"));
		this.form = new healthcare.ClinicalQuestionnaireForm({
			$wrapper: this.dialog.fields_dict.questions.$wrapper,
			clinical_questionnaire: this.clinical_questionnaire,
			on_change: () => this.refresh_status(),
		});
		await this.form.render();
		this.refresh_status();
		this.dialog.show();
	}

	refresh_status() {
		const total = this.form.items.length;
		this.$status.text(
			__("{0} of {1} answered", [this.form.count_answered(), total]),
		);
		this.dialog
			.get_primary_btn()
			.prop("disabled", this.submitting || this.form.has_missing_required());
	}

	// Shown only; the server reads the patient from the document itself.
	get_patient() {
		return this.frm.doctype === "Patient"
			? this.frm.doc.name
			: this.frm.doc.patient;
	}

	async submit() {
		if (this.submitting) return;
		this.submitting = true;
		this.refresh_status();
		try {
			const result = await frappe.xcall(
				"healthcare.healthcare.doctype.clinical_questionnaire_response.clinical_questionnaire_response.submit_response",
				{
					clinical_questionnaire: this.clinical_questionnaire,
					reference_doctype: this.frm.doctype,
					reference_name: this.frm.doc.name,
					answers: this.form.answers,
					company: this.dialog.get_value("company"),
				},
			);
			this.dialog.hide();
			this.show_result(result);
		} finally {
			this.submitting = false;
			this.refresh_status();
		}
	}
	show_result({ name, alerts, reviewers, scores }) {
		const escape = frappe.utils.escape_html;
		const totals = scores.map(
			score =>
				`${escape(score.score_group)}: ${score.score}${
					score.flag ? ` (${escape(score.flag)})` : ""
				}`,
		);
		const submitted = __("Clinical Questionnaire Response {0} submitted", [
			escape(name),
		]);
		if (!alerts.length) {
			frappe.show_alert({
				message: [submitted, ...totals].join("<br>"),
				indicator: "green",
			});
			return;
		}
		const questions = alerts
			.map(question => `<li>${escape(question)}</li>`)
			.join("");
		frappe.msgprint({
			title: __("Needs clinical review"),
			indicator: "red",
			message: `<p>${submitted}</p><ul>${questions}</ul><p>${totals.join(
				"<br>",
			)}</p>${this.get_reviewers_html(reviewers)}`,
		});
	}

	get_reviewers_html(reviewers) {
		if (!reviewers.length) {
			return `<p class="text-danger">${__(
				"Nobody else was assigned to review it: link a user to the practitioner, or set a Clinical Questionnaire Alert Role with users in Healthcare Settings.",
			)}</p>`;
		}
		const names = reviewers.map(user =>
			frappe.utils.escape_html(frappe.user.full_name(user)),
		);
		return `<p>${__("Assigned for review to {0}", [names.join(", ")])}</p>`;
	}
};

$(document).on("form-refresh", (event, frm) =>
	healthcare.ClinicalQuestionnaireLauncher.add_buttons(frm),
);
