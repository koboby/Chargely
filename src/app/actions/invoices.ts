"use server";
import { randomBytes } from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

function lagosToday() {
 return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function validateInvoiceDates(issueDate: string, dueDate: string) {
 const today = lagosToday();
 if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(issueDate) || issueDate > today) return "Issue date cannot be in the future";
 if (dueDate && (!/^\\d{4}-\\d{2}-\\d{2}$/.test(dueDate) || dueDate < issueDate)) return "Due date cannot be earlier than the issue date";
 return null;
}
export async function createInvoice(formData:FormData){
 const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/login");
 const {data:business,error:be}=await supabase.from("businesses").select("id,currency").limit(1).maybeSingle();if(be)redirect("/invoices/new?error=Could%20not%20load%20business%20details");if(!business)redirect("/onboarding");
 const descriptions=formData.getAll("description").map(v=>String(v).trim());const quantities=formData.getAll("quantity").map(v=>Number(v));const prices=formData.getAll("unit_price").map(v=>Number(v));
 const lines=descriptions.map((description,i)=>({description,quantity:quantities[i],unit_price:prices[i]})).filter(x=>x.description);
 if(!lines.length||lines.some(x=>!Number.isFinite(x.quantity)||x.quantity<=0||!Number.isFinite(x.unit_price)||x.unit_price<0))redirect("/invoices/new?error=Add%20at%20least%20one%20valid%20line%20item");
 const clientId=String(formData.get("client_id")||"");if(!clientId)redirect("/invoices/new?error=Choose%20a%20client");
 const issueDate=String(formData.get("issue_date")||lagosToday());const dueDate=String(formData.get("due_date")||"");const dateError=validateInvoiceDates(issueDate,dueDate);if(dateError)redirect(`/invoices/new?error=${encodeURIComponent(dateError)}`);
 const discount=Number(formData.get("discount")||0);const taxRate=Number(formData.get("tax_rate")||0);
 if(!Number.isFinite(discount)||discount<0||!Number.isFinite(taxRate)||taxRate<0||taxRate>100)redirect("/invoices/new?error=Enter%20a%20valid%20discount%20and%20tax%20rate");
 const {data:invoiceId,error}=await supabase.rpc("create_invoice",{p_business_id:business.id,p_client_id:clientId,p_issue_date:issueDate,p_due_date:dueDate||null,p_currency:business.currency,p_discount:discount,p_tax_rate:taxRate,p_notes:String(formData.get("notes")||"").trim()||null,p_items:lines});
 if(error)redirect("/invoices/new?error=Could%20not%20create%20invoice");revalidatePath("/dashboard");revalidatePath("/invoices");redirect(`/invoices/${invoiceId}?success=Invoice%20created%20successfully`);
}
export async function sendInvoice(id:string){
 const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/login");
 const token=randomBytes(32).toString("base64url");
 const {data:doc,error:readError}=await supabase.from("documents").select("id,status").eq("id",id).single();if(readError||!doc)redirect("/invoices?error=Invoice%20not%20found");
 if(doc.status==="draft"){const {error}=await supabase.from("documents").update({status:"sent",public_token:token}).eq("id",id);if(error)redirect(`/invoices/${id}?error=Could%20not%20prepare%20share%20link`);}
 revalidatePath(`/invoices/${id}`);revalidatePath("/invoices");redirect(`/invoices/${id}?success=Invoice%20marked%20as%20sent`);
}
export async function recordPayment(id:string,formData:FormData){
 const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/login");
 const amount=Number(formData.get("amount"));const method=String(formData.get("method")||"transfer");const note=String(formData.get("note")||"").trim()||null;
 if(!Number.isFinite(amount)||amount<=0)redirect(`/invoices/${id}?error=Enter%20a%20valid%20payment%20amount`);
 const {error}=await supabase.rpc("record_invoice_payment",{p_document_id:id,p_amount:amount,p_method:method,p_note:note});
 if(error)redirect(`/invoices/${id}?error=Could%20not%20record%20payment`);revalidatePath(`/invoices/${id}`);revalidatePath("/dashboard");redirect(`/invoices/${id}?success=Payment%20recorded%20successfully`);
}

export async function updateInvoice(id:string,formData:FormData){
 const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/login");
 const descriptions=formData.getAll("description").map(v=>String(v).trim());const quantities=formData.getAll("quantity").map(v=>Number(v));const prices=formData.getAll("unit_price").map(v=>Number(v));
 const lines=descriptions.map((description,i)=>({description,quantity:quantities[i],unit_price:prices[i]}));
 if(!lines.length||lines.length>500||lines.some(x=>!x.description||!Number.isFinite(x.quantity)||x.quantity<=0||!Number.isFinite(x.unit_price)||x.unit_price<0))redirect(`/invoices/${id}/edit?error=Check%20your%20invoice%20items`);
 const clientId=String(formData.get("client_id")||"");const issueDate=String(formData.get("issue_date")||lagosToday());const dueDate=String(formData.get("due_date")||"");const dateError=validateInvoiceDates(issueDate,dueDate);if(dateError)redirect(`/invoices/${id}/edit?error=${encodeURIComponent(dateError)}`);const discount=Number(formData.get("discount")||0);const taxRate=Number(formData.get("tax_rate")||0);
 if(!clientId||!Number.isFinite(discount)||discount<0||!Number.isFinite(taxRate)||taxRate<0||taxRate>100)redirect(`/invoices/${id}/edit?error=Enter%20valid%20invoice%20details`);
 const {error}=await supabase.rpc("update_invoice",{p_document_id:id,p_client_id:clientId,p_issue_date:issueDate,p_due_date:dueDate||null,p_discount:discount,p_tax_rate:taxRate,p_notes:String(formData.get("notes")||"").trim()||null,p_items:lines});
 if(error)redirect(`/invoices/${id}/edit?error=${encodeURIComponent(error.message.includes("payments")?"Invoices with payments cannot be edited":error.message.includes("Signed")?"Signed invoices cannot be edited":"Could not save invoice changes")}`);
 revalidatePath("/invoices");revalidatePath(`/invoices/${id}`);revalidatePath(`/i`);
 redirect(`/invoices/${id}?success=Invoice%20updated%20successfully`);
}
export async function deleteInvoice(id:string){
 const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/login");
 const {error}=await supabase.from("documents").delete().eq("id",id);
 if(error)redirect(`/invoices/${id}?error=Could%20not%20delete%20invoice`);
 revalidatePath("/invoices");revalidatePath("/dashboard");redirect("/invoices?success=Invoice%20deleted%20successfully");
}
