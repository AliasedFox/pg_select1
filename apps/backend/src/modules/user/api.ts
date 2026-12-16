import { inviteUserRequest, updateMeRequest, updateUserRequest } from "@pg_select1/shared";
import { z } from "zod";

import { type Endpoint, parseRequest, readBody } from "../../endpoint";
import {
  createSetPasswordLink,
  deleteUser,
  inviteUser,
  listUsers,
  updateMe,
  updateUser,
} from "./service";

const userParams = z.object({ id: z.uuid({ message: "There's no such user" }) });

/**
 * Who's signed in (`GET /api/me`) and changing their own name or theme (`PATCH /api/me`), and managing
 * users, for admins only: listing, inviting, changing, deleting, and making a new set-password
 * link. Changing one's own password is Better Auth's (`POST /api/auth/change-password`).
 */
export const endpoints: Endpoint[] = [
  {
    method: "get",
    path: "/api/me",
    access: "user",
    handler: (c, user) => {
      return c.json(user);
    },
  },
  {
    method: "patch",
    path: "/api/me",
    access: "user",
    handler: async (c, user) => {
      return c.json(await updateMe(user.id, parseRequest(updateMeRequest, await readBody(c))));
    },
  },
  {
    method: "get",
    path: "/api/users",
    access: "admin",
    handler: async (c) => {
      return c.json({ users: await listUsers() });
    },
  },
  {
    method: "post",
    path: "/api/users",
    access: "admin",
    handler: async (c) => {
      const invite = parseRequest(inviteUserRequest, await readBody(c));
      return c.json(await inviteUser(invite), 201);
    },
  },
  {
    method: "patch",
    path: "/api/users/:id",
    access: "admin",
    handler: async (c) => {
      const { id } = parseRequest(userParams, c.req.param());
      const changes = parseRequest(updateUserRequest, await readBody(c));
      return c.json(await updateUser(id, changes));
    },
  },
  {
    method: "delete",
    path: "/api/users/:id",
    access: "admin",
    handler: async (c, user) => {
      const { id } = parseRequest(userParams, c.req.param());
      await deleteUser(id, user.id);
      return c.body(null, 204);
    },
  },
  {
    method: "post",
    path: "/api/users/:id/set-password-link",
    access: "admin",
    handler: async (c) => {
      const { id } = parseRequest(userParams, c.req.param());
      return c.json(await createSetPasswordLink(id));
    },
  },
];
