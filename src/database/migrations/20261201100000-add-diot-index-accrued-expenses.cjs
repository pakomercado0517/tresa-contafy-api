'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.addIndex(
      'accrued_expenses',
      ['profile_id', 'año', 'mes', 'rfc_emisor'],
      { name: 'accrued_expenses_diot_profile_period_rfc' }
    );
  },

  async down(queryInterface) {
    await queryInterface.removeIndex(
      'accrued_expenses',
      'accrued_expenses_diot_profile_period_rfc'
    );
  },
};
