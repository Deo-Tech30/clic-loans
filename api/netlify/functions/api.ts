import express from "express";
import serverless from "serverless-http";
import app from "../../src/index"; // Import your existing Express app

export const handler = serverless(app);