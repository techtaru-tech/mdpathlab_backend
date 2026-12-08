import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { LabAuthGuard } from '../lab-auth/lab-auth.guard.js';
import { LabCreateBookingDto, PartnerAddressDto, PartnerQuoteDto, PatientPhoneDto, VerifyPatientDto } from '../partner-bookings/dto/partner-booking.dto.js';
import { LabBookingsService } from './lab-bookings.service.js';

type LabRequest = { lab: { labId: string } };

/**
 * Lab portal → Bookings → "Create booking". Always the lab in the token; the patient only through the OTP-backed
 * patientToken from /patient/verify, which is tied to this lab and expires in 30 minutes. The new booking shows up in
 * the lab's own bookings list (GET /lab/orders).
 */
@Controller('lab/bookings')
@UseGuards(LabAuthGuard)
export class LabBookingsController {
  constructor(private readonly bookings: LabBookingsService) {}

  // The lab's own walk-in centre — the only centre a lab books centre visits at.
  // Approved doctors / clinics for the optional "Referred by" (this lab's own and the ones admin manages).
  @Get('referrers')
  referrers(@Req() req: LabRequest) {
    return this.bookings.referrers(req.lab.labId);
  }

  @Get('centre')
  centre(@Req() req: LabRequest) {
    return this.bookings.ownCentre(req.lab.labId);
  }

  @Post('patient/otp')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  sendOtp(@Body() dto: PatientPhoneDto) {
    return this.bookings.sendPatientOtp(dto.phone);
  }

  @Post('patient/verify')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verify(@Req() req: LabRequest, @Body() dto: VerifyPatientDto) {
    return this.bookings.verifyPatient(req.lab.labId, dto.phone, dto.otp, dto.name);
  }

  @Post('patient/addresses')
  addAddress(@Req() req: LabRequest, @Body() dto: PartnerAddressDto) {
    const { patientToken, ...address } = dto;
    return this.bookings.addAddress(req.lab.labId, patientToken, address);
  }

  @Post('quote')
  quote(@Req() req: LabRequest, @Body() dto: PartnerQuoteDto) {
    return this.bookings.quote(req.lab.labId, dto);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(@Req() req: LabRequest, @Body() dto: LabCreateBookingDto) {
    return this.bookings.create(req.lab.labId, dto);
  }
}
