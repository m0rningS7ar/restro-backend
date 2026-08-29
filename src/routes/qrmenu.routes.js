const { Router } = require("express");
const { getQRMenuInit , placeOrderViaQrMenu, collectFeedback } = require("../controllers/qrmenu.controller");
const { getMealPlan, createMealBookings, getMyMealBookings, cancelMealBooking } = require("../controllers/meal_booking.controller");
const router = Router();

router.get(
  "/:qrcode",
  getQRMenuInit
);

router.post(
  "/:qrcode/place-order",
  placeOrderViaQrMenu
);

router.post(
  "/:qrcode/feedback",
  collectFeedback
)

router.get(
  "/:qrcode/meal-plan",
  getMealPlan
);

router.post(
  "/:qrcode/meal-bookings",
  createMealBookings
);

router.get(
  "/:qrcode/meal-bookings",
  getMyMealBookings
);

router.post(
  "/:qrcode/meal-bookings/:id/cancel",
  cancelMealBooking
);

module.exports = router;
