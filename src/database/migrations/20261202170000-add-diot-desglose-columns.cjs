'use strict';

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('accrued_expenses', 'diot_desglose', {
      type: Sequelize.JSONB,
      allowNull: true,
    });
    await queryInterface.addColumn('payment_complement_items', 'impuestos_dr', {
      type: Sequelize.JSONB,
      allowNull: true,
    });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('payment_complement_items', 'impuestos_dr');
    await queryInterface.removeColumn('accrued_expenses', 'diot_desglose');
  },
};
