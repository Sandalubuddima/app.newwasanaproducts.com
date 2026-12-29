import { route } from "@/server/api";
import { linkDeviceUser, unlinkDeviceUser } from "@/server/punches";
import { linkSchema, unlinkSchema } from "@/server/schemas";

export const POST = route("attendance:write", linkSchema, ({ user, input }) => linkDeviceUser(user, input));

export const DELETE = route("attendance:write", unlinkSchema, ({ user, input }) =>
  unlinkDeviceUser(user, input.deviceUserId),
);
